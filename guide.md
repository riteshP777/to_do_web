# Aura Todo — End-to-End AWS Serverless Deployment Guide

This guide walks you through setting up the complete **Aura Todo** stack in AWS from database to frontend:

1. **DynamoDB** (`Tasks` table)
2. **S3 + CloudFront** (private bucket + HTTPS CDN with Origin Access Control)
3. **Amazon Cognito** (User Pool + Hosted UI + PKCE)
4. **IAM** (Least-privilege execution role for Lambda)
5. **AWS Lambda** (Node.js ES module API handler)
6. **Amazon API Gateway** (REST API + Cognito Authorizer + CORS + Gateway Responses)
7. **Frontend Configuration & Upload** (`frontend/config.js`, upload to S3, CloudFront invalidation)
8. **Testing & Two-User Data Isolation Verification**
9. **Common Pitfalls & Troubleshooting**
10. **Updating & Cleaning Up**

> **About this project:** the application code (frontend and Lambda) was generated with AI. This guide covers how the AWS services are wired together so the app actually works end to end.

---

## Architecture Overview

```text
Browser
  ├── Loads site ──▶ CloudFront (HTTPS) ──(Origin Access Control)──▶ private S3 bucket
  │                    (index.html, home.html, config.js, models/, views/, controllers/, public/)
  ├── Login / Sign Up ──▶ Cognito Hosted UI (Auth Code + PKCE, no client secret)
  │                         └── Returns ?code=... ──▶ authModel.js exchanges for ID token
  └── API Requests (Authorization: Bearer <id_token>)
        └──▶ API Gateway REST (/tasks, /tasks/{id}, /tasks/import)
               ├── Cognito User Pool Authorizer verifies token & extracts claims.sub
               └──▶ AWS Lambda (lambda/index.mjs -> routes/controllers/models, Node.js ESM)
                      └──▶ DynamoDB table "Tasks" (PK: userId, SK: id)
```

**Important Security Rule:** `userId` is always taken from `event.requestContext.authorizer.claims.sub` inside Lambda—never from the URL or request body.

### Why this order?

The CloudFront domain (`https://dxxxxxxxx.cloudfront.net`) is needed in **Cognito callback URLs**, **Lambda `ALLOWED_ORIGIN`**, and **API Gateway CORS**. So we create S3 + CloudFront **first** (Step 2), then reuse that domain everywhere. The actual website files are uploaded at the end (Step 7), once `config.js` has real values.

### Values to keep in a notepad

Fill this in as you go. You will need every one of them later.

| Value | Where you get it | Example |
|---|---|---|
| Region | Console top-right (keep it the same everywhere) | `us-east-1` |
| Account ID | Console top-right menu | `123456789012` |
| DynamoDB table ARN | Step 1 | `arn:aws:dynamodb:us-east-1:123456789012:table/Tasks` |
| S3 bucket name | Step 2 | `aura-todo-frontend-yourname-123` |
| CloudFront domain | Step 2 | `d1234abcd5678.cloudfront.net` |
| CloudFront distribution ID | Step 2 | `E1ABCDEF234567` |
| Cognito domain | Step 3 | `https://aura-todo-yourname.auth.us-east-1.amazoncognito.com` |
| Cognito Client ID | Step 3 | `1234567890abcdefghijklmnop` |
| API Invoke URL | Step 6 | `https://abc123xyz.execute-api.us-east-1.amazonaws.com/prod` |

---

## Step 1: Create the DynamoDB Table (`Tasks`)

1. Sign in to the **AWS Management Console** and select your target region (for example, `us-east-1`). Keep this exact region for Cognito, Lambda, API Gateway, and S3.
2. Open **DynamoDB -> Tables -> Create table**.
3. Configure:
   - **Table name:** `Tasks`
   - **Partition key:** `userId` — Type: **String**
   - **Sort key:** `id` — Type: **String**
4. Under **Table settings**, select **Customize settings**:
   - **Read/write capacity settings:** **On-demand**
5. Click **Create table**.
6. Wait until status is **Active**, open the `Tasks` table, and under **General information -> Additional info**, copy the **Amazon Resource Name (ARN)**.
   - Example: `arn:aws:dynamodb:us-east-1:123456789012:table/Tasks`

---

## Step 2: Host the Frontend on S3 + CloudFront

The bucket stays **private**. Only CloudFront can read it, using **Origin Access Control (OAC)**. Visitors always go through HTTPS on the CloudFront domain.

### 2A. Create the S3 bucket

1. Open **S3 -> Buckets -> Create bucket**.
2. Configure:
   - **Bucket type:** General purpose
   - **Bucket name:** globally unique, e.g. `aura-todo-frontend-yourname-123`
   - **Region:** the same region as everything else
   - **Block Public Access settings for this bucket:** keep **Block *all* public access** **checked** (do NOT make the bucket public)
   - **Do NOT enable "Static website hosting".** OAC only works with the normal S3 (REST) endpoint, not the website endpoint.
3. Click **Create bucket**. Leave it empty for now.

### 2B. Create the CloudFront distribution

1. Open **CloudFront -> Distributions -> Create distribution**.
2. Enter a **Distribution name** (e.g. `aura-todo-frontend`) and click **Next**.
   - *(If the console asks you to pick a pricing plan, choose the free or lowest-cost option if one is offered; this is a small demo project.)*
3. For **Origin type**, choose **Amazon S3**, then select the bucket you just created.
   - Use the **S3 bucket** from the dropdown (the one ending in `.s3.<region>.amazonaws.com`), **not** a website endpoint URL.
4. For **Origin access**, choose **Origin access control settings (recommended)** and use the default/auto-created OAC if prompted. Do not choose "Legacy access identities".
5. Leave the recommended cache settings as they are. **AWS WAF is optional** and adds cost, so you can skip it for this project.
6. Click **Next**, review, then **Create distribution**.
7. Copy and save:
   - the **Distribution domain name** (e.g. `d1234abcd5678.cloudfront.net`)
   - the **Distribution ID** (e.g. `E1ABCDEF234567`)

### 2C. Allow CloudFront to read the bucket (bucket policy)

CloudFront often adds this policy for you when the distribution is created. Check it anyway:

1. Open **S3 -> your bucket -> Permissions -> Bucket policy**.
2. If the policy is empty (or CloudFront showed a banner with a **Copy policy** button), paste this, replacing `<BUCKET_NAME>`, `<ACCOUNT_ID>`, and `<DISTRIBUTION_ID>`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowCloudFrontServicePrincipalReadOnly",
      "Effect": "Allow",
      "Principal": {
        "Service": "cloudfront.amazonaws.com"
      },
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::<BUCKET_NAME>/*",
      "Condition": {
        "StringEquals": {
          "AWS:SourceArn": "arn:aws:cloudfront::<ACCOUNT_ID>:distribution/<DISTRIBUTION_ID>"
        }
      }
    }
  ]
}
```

3. Click **Save changes**.

The `Condition` makes sure only *your* distribution can read the bucket, not every CloudFront distribution in the world.

### 2D. Set the default root object

1. Open your distribution -> **Settings** tab (or **General**) -> **Edit**.
2. **Default root object:** `index.html`
3. Click **Save changes** and wait until **Last modified** shows a date instead of *Deploying* (a few minutes).

You now have your site URL: `https://<your-cloudfront-domain>`. It will show an error until you upload files in Step 7. That is expected.

---

## Step 3: Create the Cognito User Pool (Hosted UI + PKCE)

> The Cognito console is updated often. Labels may differ slightly from what is written here, but the settings below are what matter.

1. Open **Amazon Cognito -> User pools -> Create user pool**.
2. **Step 1 — Configure sign-in experience:**
   - Under **Cognito user pool sign-in options**, check **Email**.
   - Click **Next**.
3. **Step 2 — Configure security requirements:**
   - Keep the default password policy (or customize).
   - For quick testing, choose **No MFA** (or Optional MFA).
   - Under **User account recovery**, keep defaults and click **Next**.
4. **Step 3 — Configure sign-up experience:**
   - Ensure **Enable self-registration** is checked (allows users to sign up).
   - Keep **Allow Cognito to automatically send messages to verify and confirm** checked (**Send email message, verify email address**).
   - Click **Next**.
5. **Step 4 — Configure message delivery:**
   - Select **Send email with Cognito** (free sandbox limit of 50 emails/day, ideal for dev/testing; use Amazon SES for production).
   - Click **Next**.
6. **Step 5 — Integrate your app:**
   - **User pool name:** `aura-todo-users`
   - Check **Use the Cognito Hosted UI**.
   - **Domain type:** **Use a Cognito domain** -> enter a unique prefix (e.g., `aura-todo-yourname`).
     - Note your full domain: `https://aura-todo-yourname.auth.<REGION>.amazoncognito.com` (no trailing slash).
   - **Initial app client:**
     - **App type:** **Public client**
     - **App client name:** `aura-todo-web`
     - **Client secret:** **Don't generate a client secret** (PKCE in the browser must NOT use a client secret).
   - **Allowed callback URLs:**
     - Add `https://<your-cloudfront-domain>/home.html`
     - *(Optional, for local testing) also add `http://localhost:3000/home.html`*
   - Expand **Advanced app client settings** (or edit after creation):
     - **Authentication flows:** Ensure `ALLOW_USER_SRP_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH` are enabled.
     - **OAuth 2.0 grant types:** Check **Authorization code grant** ONLY (uncheck *Implicit grant*).
     - **OpenID Connect scopes:** Check `openid`, `email`, `profile`.
   - Click **Next**, review, and click **Create user pool**.
7. **Add the Allowed Sign-out URL:**
   - Open your new User Pool -> **App integration** tab -> scroll down to **App client list** -> click `aura-todo-web`.
   - Copy the **Client ID**.
   - Click **Edit** on **Hosted UI**:
     - Under **Allowed sign-out URLs**, add `https://<your-cloudfront-domain>/index.html` *(and `http://localhost:3000/index.html` if you test locally)*.
     - Click **Save changes**.

---

## Step 4: Create the Least-Privilege IAM Role for Lambda

1. Open **IAM -> Policies -> Create policy**.
2. Switch to the **JSON** editor and paste the policy below (replace `<REGION>`, `<ACCOUNT_ID>`, and `<LAMBDA_NAME>` such as `aura-todo-api`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "LambdaCloudWatchLogs",
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "arn:aws:logs:<REGION>:<ACCOUNT_ID>:log-group:/aws/lambda/<LAMBDA_NAME>:*"
    },
    {
      "Sid": "DynamoDBTasksTableAccess",
      "Effect": "Allow",
      "Action": [
        "dynamodb:Query",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:BatchWriteItem"
      ],
      "Resource": "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Tasks"
    }
  ]
}
```

3. Click **Next**, name the policy `AuraTodoLambdaPolicy`, and click **Create policy**.
4. Open **IAM -> Roles -> Create role**:
   - **Trusted entity type:** **AWS service**
   - **Use case:** **Lambda**
   - Click **Next**, search for and check `AuraTodoLambdaPolicy`, click **Next**.
   - **Role name:** `AuraTodoLambdaRole`
   - Click **Create role**.

---

## Step 5: Create & Deploy the AWS Lambda Function

1. Open **AWS Lambda -> Create function**.
2. Choose **Author from scratch**:
   - **Function name:** `aura-todo-api`
   - **Runtime:** **Node.js 24.x** (or **Node.js 22.x**)
     - Do **not** pick Node.js 20.x. AWS deprecated it on April 30, 2026 and it is scheduled to be blocked for new functions and updates. Newer runtimes use `async/await` handlers, which is what an ES module `export const handler = async (event) => {...}` already uses.
   - **Architecture:** `x86_64` (or `arm64`)
   - Expand **Change default execution role** -> select **Use an existing role** -> choose `AuraTodoLambdaRole`.
3. Click **Create function**.
4. In the **Code** tab:
   - Package the MVC files inside `lambda/` into a `.zip` file keeping `index.mjs` at the archive root (include `index.mjs`, `package.json`, `routes/`, `controllers/`, `models/`, and `utils/`; exclude `node_modules/` and `index.test.mjs`).
   - Click **Upload from -> .zip file**, select your archive, and click **Save**.
   - *(Note: the Node.js Lambda runtimes already include `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb`, so you do not need to upload `node_modules`.)*
5. Scroll to **Runtime settings** -> verify **Handler** is `index.handler` (click **Edit** if it is not).
6. Open **Configuration -> Environment variables -> Edit** and add:
   - `TABLE_NAME` = `Tasks`
   - `ALLOWED_ORIGIN` = `https://<your-cloudfront-domain>` (exact CloudFront URL, e.g. `https://d1234abcd5678.cloudfront.net` — **no trailing slash**, **no quotes**, and **single origin only**, not comma-separated)
     - *For local testing only, temporarily use `http://localhost:3000` and switch it back afterwards.*
7. Click **Save**.

---

## Step 6: Create the API Gateway REST API

1. Open **Amazon API Gateway -> Create API**.
2. Find **REST API** (NOT *REST API Private* and NOT *HTTP API*) and click **Build**.
3. **API name:** `aura-todo-api` | **Endpoint Type:** **Regional** -> click **Create API**.

### 6A. Create the Cognito Authorizer
1. In the left sidebar of your API, click **Authorizers -> Create authorizer**.
2. Configure:
   - **Authorizer name:** `CognitoAuthorizer`
   - **Authorizer type:** **Cognito**
   - **Cognito user pool:** Select `aura-todo-users`
   - **Token source:** `Authorization`
3. Click **Create authorizer**.

### 6B. Create Resources & Methods
1. Click **Resources** in the left sidebar.
2. Select `/` -> click **Create resource**:
   - **Resource name:** `tasks`
   - Click **Create resource**.
3. Select `/tasks` -> click **Create method**:
   - **Method type:** `GET`
   - **Integration type:** **Lambda function**
   - Toggle **Lambda proxy integration** **ON**
   - **Lambda function:** Select `aura-todo-api`
   - Click **Create method**.
4. Select `/tasks` -> click **Create method** -> create `POST` with **Lambda proxy integration ON** -> `aura-todo-api`.
5. *(Optional, for one-time `localStorage` import)* Select `/tasks` -> **Create resource** -> Resource name: `import` -> under `/tasks/import`, create `POST` with **Lambda proxy integration ON** -> `aura-todo-api`.
6. Select `/tasks` -> **Create resource**:
   - **Resource name:** `{id}`
   - Click **Create resource** (creates `/tasks/{id}`).
7. Select `/tasks/{id}` -> create **`PUT`** and **`DELETE`** methods, both with **Lambda proxy integration ON** -> `aura-todo-api`.

### 6C. Attach Cognito Authorizer to Every Method
Repeat for each of these methods (`GET /tasks`, `POST /tasks`, `POST /tasks/import`, `PUT /tasks/{id}`, `DELETE /tasks/{id}`):
1. Click the method (e.g., `GET` under `/tasks`).
2. Open the **Method request** tab -> click **Edit**.
3. Under **Authorization**, select **`CognitoAuthorizer`**.
4. Click **Save**.

> **Important:** Do **NOT** attach `CognitoAuthorizer` to `OPTIONS` methods—browsers never send `Authorization` headers on CORS preflight requests.

### 6D. Enable CORS on All Resources
Use your CloudFront URL as the allowed origin, with **single quotes** and **no trailing slash**: `'https://<your-cloudfront-domain>'`.

1. Select `/tasks` -> click **Enable CORS**:
   - **Gateway responses:** Check `DEFAULT_4XX` and `DEFAULT_5XX`
   - **Access-Control-Allow-Methods:** Check `GET`, `POST`, `OPTIONS`
   - **Access-Control-Allow-Headers:** `Content-Type,Authorization`
   - **Access-Control-Allow-Origin:** `'https://<your-cloudfront-domain>'`
   - Click **Save**.
2. Select `/tasks/{id}` -> click **Enable CORS**:
   - Check `PUT`, `DELETE`, `OPTIONS`
   - **Access-Control-Allow-Headers:** `Content-Type,Authorization`
   - **Access-Control-Allow-Origin:** `'https://<your-cloudfront-domain>'`
   - Click **Save**.
3. *(If using `/tasks/import`)* Select `/tasks/import` -> **Enable CORS** for `POST`, `OPTIONS` with the same headers and origin.
4. Double-check **Gateway responses** in the left sidebar:
   - Open **Default 4XX** and **Default 5XX** and verify both have:
     - `Access-Control-Allow-Origin`: `'https://<your-cloudfront-domain>'`
     - `Access-Control-Allow-Headers`: `'Content-Type,Authorization'`
   - *(In API Gateway Gateway Responses, header values must be wrapped in single quotes!)*

> **One origin only:** CORS here allows a single origin. If you also want to test from `http://localhost:3000`, switch Lambda `ALLOWED_ORIGIN`, the CORS settings, and the Gateway Responses to localhost for that session, then switch back to CloudFront and redeploy.

### 6E. Deploy the API Stage
1. Click **Deploy API** (top right of Resources view).
2. **Stage:** `[New stage]` -> **Stage name:** `prod` -> click **Deploy**.
3. Copy the **Invoke URL** displayed at the top of the `prod` stage page:
   - Example: `https://abc123xyz.execute-api.us-east-1.amazonaws.com/prod` (no trailing slash).

---

## Step 7: Configure `config.js` and Upload the Frontend

### 7A. Update `frontend/config.js`
Edit `frontend/config.js` with your exact values from Steps 3 and 6E:

```javascript
window.AURA_CONFIG = {
    COGNITO_DOMAIN: 'https://aura-todo-yourname.auth.us-east-1.amazoncognito.com',
    CLIENT_ID: '1234567890abcdefghijklmnop',
    REDIRECT_URI: `${window.location.origin}/home.html`,
    LOGOUT_URI: `${window.location.origin}/index.html`,
    API_BASE_URL: 'https://abc123xyz.execute-api.us-east-1.amazonaws.com/prod',
    SCOPES: 'openid email profile'
};
```

`REDIRECT_URI` and `LOGOUT_URI` are built from the current origin, so they automatically become `https://<cloudfront-domain>/home.html` and `.../index.html`. They must match the Cognito URLs from Step 3 exactly.

### 7B. Upload the files to S3

Upload the **contents** of `frontend/` to the **root** of the bucket, so that `index.html` sits at the top level (not inside a `frontend/` folder). That means `index.html`, `home.html`, `config.js`, `models/`, `views/`, `controllers/`, and `public/`.

**Option 1 — Console:**
1. Open **S3 -> your bucket -> Upload**.
2. Drag in everything *inside* `frontend/` (select all files and folders, not the `frontend` folder itself).
3. Click **Upload**.

**Option 2 — AWS CLI** (if you have it configured):
```bash
aws s3 sync frontend/ s3://<BUCKET_NAME> --delete
```

### 7C. Open your site
Visit `https://<your-cloudfront-domain>`. You should see the landing page (`index.html`).

> If you see `AccessDenied` or a 403, check Step 2C (bucket policy) and 2D (default root object), and confirm `index.html` is at the bucket root.

### 7D. Optional: local static preview
For quick UI work without S3, serve `frontend/` locally on port `3000` (e.g., `npx serve frontend -l 3000`) and open `http://localhost:3000`. This needs the localhost URLs added in Cognito and the CORS/Lambda origin switched to localhost (see the note in Step 6D).

---

## Step 8: Test Two-User Data Isolation

Use your CloudFront URL below (or `http://localhost:3000` if you are testing locally).

1. **User A (Normal Browser Window):**
   - Open `https://<your-cloudfront-domain>`, click **Sign Up**, create `userA@example.com`, enter the email verification code, and sign in.
   - You will be redirected to `/home.html`. Create a task titled `"User A Private Task"`.
   - Open DevTools -> **Console** and run:
     ```js
     JSON.parse(atob(localStorage.getItem('aura_id_token').split('.')[1])).sub
     ```
     Note User A's `sub` UUID and the task `id` returned by `POST /tasks` in the **Network** tab.
2. **User B (Incognito / Private Window):**
   - Open the same URL in an Incognito window, click **Sign Up**, register `userB@example.com`, and verify email.
   - Confirm User B lands on `/home.html` and sees **0 tasks** (none of User A's tasks).
   - Create a task titled `"User B Task"`.
3. **Cross-User Isolation Check (`curl`):**
   - Grab User B's `id_token` from Incognito DevTools (`localStorage.getItem('aura_id_token')`) and try to modify or delete User A's task ID:
     ```bash
     curl -i -X DELETE "https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com/prod/tasks/USER_A_TASK_ID" \
       -H "Authorization: Bearer USER_B_ID_TOKEN"
     ```
   - **Expected response:** `HTTP/1.1 404 Not Found` (`{"error":"Task not found"}`), proving User B cannot access or delete User A's items.
4. **Verify in DynamoDB Console:**
   - Open **DynamoDB -> Tables -> Tasks -> Explore table items** and confirm items are stored under two separate `userId` (`sub`) partition keys.

---

## Step 9: Common Pitfalls

1. **CORS errors hiding `401` / `403` / `500` responses:**
   - API Gateway rejects expired/missing tokens before invoking Lambda. If **Gateway Responses** (`DEFAULT_4XX` / `DEFAULT_5XX`) do not include `Access-Control-Allow-Origin` and `Access-Control-Allow-Headers`, the browser blocks the error response as a CORS error and `authModel.js` cannot detect the `401` to trigger logout.
2. **Attaching the Authorizer to `OPTIONS`:**
   - Leave `OPTIONS` methods set to **Authorization: None**. Browser CORS preflight requests do not carry `Authorization` headers.
3. **Using Access Token instead of ID Token:**
   - A standard API Gateway Cognito User Pool Authorizer expects the **ID token** (`id_token`) when custom OAuth resource server scopes are not configured. `authModel.js` sends `id_token` automatically.
4. **Forgetting to redeploy API Gateway:**
   - Any change to methods, authorizers, CORS, or Gateway Responses requires clicking **Deploy API -> `prod`** before taking effect.
5. **Cognito `redirect_mismatch` errors:**
   - Callback and Sign-out URLs in Cognito App Client settings must match `REDIRECT_URI` and `LOGOUT_URI` in `frontend/config.js` character-for-character (protocol, port, and exact path). A trailing slash or `http` vs `https` mismatch is enough to break it.
6. **App Client generated with a Secret:**
   - Browser PKCE token exchange (`/oauth2/token`) fails with `invalid_client` if the Cognito App Client has a client secret. Always create it as a **Public client** with no secret.
7. **CloudFront `AccessDenied` / 403 on the site URL:**
   - Usually the bucket policy is missing or has the wrong distribution ID (Step 2C), the OAC is not attached to the origin, or `index.html` is not at the bucket root. Also make sure you did not turn on S3 static website hosting and point CloudFront at the website endpoint.
8. **Still seeing old files after uploading changes:**
   - CloudFront caches files. Run an invalidation (Step 10) after every upload, especially for `config.js`, `.js`, and `.html` files.
9. **CORS works on localhost but not on CloudFront (or the other way round):**
   - `ALLOWED_ORIGIN`, the API Gateway CORS settings, and the Gateway Responses all allow one origin at a time. Make sure all three match the URL in your browser's address bar, then redeploy the API.
10. **Lambda runtime errors after picking Node.js 20.x:**
    - Node.js 20 is deprecated on Lambda. Use Node.js 24.x or 22.x (Step 5).

---

## Step 10: Updating & Cleaning Up

### Update the website after code changes
```bash
aws s3 sync frontend/ s3://<BUCKET_NAME> --delete
aws cloudfront create-invalidation --distribution-id <DISTRIBUTION_ID> --paths "/*"
```
Or upload via the S3 console, then in **CloudFront -> your distribution -> Invalidations -> Create invalidation**, enter `/*`.

### Update the Lambda code
Re-zip `lambda/` (same rules as Step 5) and upload it in the **Code** tab. No API redeploy is needed for Lambda-only changes.

### Clean up to avoid charges
Delete in this order when you are done with the project:
1. **CloudFront:** disable the distribution, wait for it to finish, then delete it.
2. **S3:** empty the bucket, then delete it.
3. **API Gateway:** delete the REST API.
4. **Lambda:** delete the function (and its CloudWatch log group).
5. **Cognito:** delete the user pool.
6. **DynamoDB:** delete the `Tasks` table.
7. **IAM:** delete `AuraTodoLambdaRole` and `AuraTodoLambdaPolicy`.
