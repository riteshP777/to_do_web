# Aura Todo — End-to-End AWS Serverless Deployment Guide

This guide walks you through setting up the complete **Aura Todo** stack in AWS from database to frontend:

1. **DynamoDB** (`Tasks` table)
2. **Amazon Cognito** (User Pool + Hosted UI + PKCE)
3. **IAM** (Least-privilege execution role for Lambda)
4. **AWS Lambda** (`Node.js 20` ES module API handler)
5. **Amazon API Gateway** (REST API + Cognito Authorizer + CORS + Gateway Responses)
6. **Frontend Configuration & Hosting** (`frontend/config.js`, S3 + CloudFront or local static preview)
7. **Testing & Two-User Data Isolation Verification**
8. **Common Pitfalls & Troubleshooting**

---

## Architecture Overview

```text
Browser (frontend/index.html & home.html on S3 + CloudFront)
  ├── Login / Sign Up ──▶ Cognito Hosted UI (Auth Code + PKCE, no client secret)
  │                         └── Returns ?code=... ──▶ authModel.js exchanges for ID token
  └── API Requests (Authorization: Bearer <id_token>)
        └──▶ API Gateway REST (/tasks, /tasks/{id}, /tasks/import)
               ├── Cognito User Pool Authorizer verifies token & extracts claims.sub
               └──▶ AWS Lambda (lambda/index.mjs -> routes/controllers/models, Node.js 20 ESM)
                      └──▶ DynamoDB table "Tasks" (PK: userId, SK: id)
```

**Important Security Rule:** `userId` is always taken from `event.requestContext.authorizer.claims.sub` inside Lambda—never from the URL or request body.

---

## Step 1: Create the DynamoDB Table (`Tasks`)

1. Sign in to the **AWS Management Console** and select your target region (for example, `us-east-1`). Keep this exact region for Cognito, Lambda, and API Gateway.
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

## Step 2: Create the Cognito User Pool (Hosted UI + PKCE)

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
     - Add `http://localhost:3000/home.html`
     - *(If deploying to S3/CloudFront later, also add `https://YOUR_CLOUDFRONT_DOMAIN/home.html`)*
   - Expand **Advanced app client settings** (or edit after creation):
     - **Authentication flows:** Ensure `ALLOW_USER_SRP_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH` are enabled.
     - **OAuth 2.0 grant types:** Check **Authorization code grant** ONLY (uncheck *Implicit grant*).
     - **OpenID Connect scopes:** Check `openid`, `email`, `profile`.
   - Click **Next**, review, and click **Create user pool**.
7. **Add the Allowed Sign-out URL:**
   - Open your new User Pool -> **App integration** tab -> scroll down to **App client list** -> click `aura-todo-web`.
   - Copy the **Client ID**.
   - Click **Edit** on **Hosted UI**:
     - Under **Allowed sign-out URLs**, add `http://localhost:3000/index.html` (and your production `https://.../index.html` if applicable).
     - Click **Save changes**.

---

## Step 3: Create the Least-Privilege IAM Role for Lambda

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

## Step 4: Create & Deploy the AWS Lambda Function

1. Open **AWS Lambda -> Create function**.
2. Choose **Author from scratch**:
   - **Function name:** `aura-todo-api`
   - **Runtime:** **Node.js 20.x**
   - **Architecture:** `x86_64` (or `arm64`)
   - Expand **Change default execution role** -> select **Use an existing role** -> choose `AuraTodoLambdaRole`.
3. Click **Create function**.
4. In the **Code** tab:
   - Package the MVC files inside `lambda/` into a `.zip` file keeping `index.mjs` at the archive root (include `index.mjs`, `package.json`, `routes/`, `controllers/`, `models/`, and `utils/`; exclude `node_modules/` and `index.test.mjs`).
   - Click **Upload from -> .zip file**, select your archive, and click **Save**.
   - *(Note: Node.js 20 Lambda already includes `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb`, so you do not need to upload `node_modules`.)*
5. Scroll to **Runtime settings** -> verify **Handler** is `index.handler` (click **Edit** if it is not).
6. Open **Configuration -> Environment variables -> Edit** and add:
   - `TABLE_NAME` = `Tasks`
   - `ALLOWED_ORIGIN` = `*` *(temporarily until CloudFront is created in Step 6B, or `http://localhost:3000` for local preview; once CloudFront is created, change this to your exact CloudFront URL such as `https://d1234abcd5678.cloudfront.net` — **no trailing slash**, **no quotes**, and **single origin only**, not comma-separated)*
7. Click **Save**.

---

## Step 5: Create the API Gateway REST API

1. Open **Amazon API Gateway -> Create API**.
2. Find **REST API** (NOT *REST API Private* and NOT *HTTP API*) and click **Build**.
3. **API name:** `aura-todo-api` | **Endpoint Type:** **Regional** -> click **Create API**.

### 5A. Create the Cognito Authorizer
1. In the left sidebar of your API, click **Authorizers -> Create authorizer**.
2. Configure:
   - **Authorizer name:** `CognitoAuthorizer`
   - **Authorizer type:** **Cognito**
   - **Cognito user pool:** Select `aura-todo-users`
   - **Token source:** `Authorization`
3. Click **Create authorizer**.

### 5B. Create Resources & Methods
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

### 5C. Attach Cognito Authorizer to Every Method
Repeat for each of these methods (`GET /tasks`, `POST /tasks`, `POST /tasks/import`, `PUT /tasks/{id}`, `DELETE /tasks/{id}`):
1. Click the method (e.g., `GET` under `/tasks`).
2. Open the **Method request** tab -> click **Edit**.
3. Under **Authorization**, select **`CognitoAuthorizer`**.
4. Click **Save**.

> **Important:** Do **NOT** attach `CognitoAuthorizer` to `OPTIONS` methods—browsers never send `Authorization` headers on CORS preflight requests.

### 5D. Enable CORS on All Resources
1. Select `/tasks` -> click **Enable CORS**:
   - **Gateway responses:** Check `DEFAULT_4XX` and `DEFAULT_5XX`
   - **Access-Control-Allow-Methods:** Check `GET`, `POST`, `OPTIONS`
   - **Access-Control-Allow-Headers:** `Content-Type,Authorization`
   - **Access-Control-Allow-Origin:** `'http://localhost:3000'` (or `'*'` during local dev)
   - Click **Save**.
2. Select `/tasks/{id}` -> click **Enable CORS**:
   - Check `PUT`, `DELETE`, `OPTIONS`
   - **Access-Control-Allow-Headers:** `Content-Type,Authorization`
   - **Access-Control-Allow-Origin:** `'http://localhost:3000'` (or `'*'`)
   - Click **Save**.
3. *(If using `/tasks/import`)* Select `/tasks/import` -> **Enable CORS** for `POST`, `OPTIONS` with the same headers and origin.
4. Double-check **Gateway responses** in the left sidebar:
   - Open **Default 4XX** and **Default 5XX** and verify both have:
     - `Access-Control-Allow-Origin`: `'http://localhost:3000'` (or `'*'`)
     - `Access-Control-Allow-Headers`: `'Content-Type,Authorization'`
   - *(In API Gateway Gateway Responses, header values must be wrapped in single quotes!)*

### 5E. Deploy the API Stage
1. Click **Deploy API** (top right of Resources view).
2. **Stage:** `[New stage]` -> **Stage name:** `prod` -> click **Deploy**.
3. Copy the **Invoke URL** displayed at the top of the `prod` stage page:
   - Example: `https://abc123xyz.execute-api.us-east-1.amazonaws.com/prod` (no trailing slash).

---

## Step 6: Configure & Run the Frontend

### 6A. Update `frontend/config.js`
Edit `frontend/config.js` with your exact values from Steps 2 and 5E:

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

### 6B. Option 1 — Host Frontend in AWS (S3 + CloudFront)
1. Create an S3 bucket (e.g., `aura-todo-frontend-<unique>`) and upload the entire contents of `frontend/` (`index.html`, `home.html`, `config.js`, `models/`, `views/`, `controllers/`, and `public/`) directly to the root of the bucket (preserving subfolder paths).
2. Create a **CloudFront distribution** pointing to that S3 bucket using **Origin Access Control (OAC)**, with **Default root object** set to `index.html`.
3. Update:
   - **Cognito App Client Hosted UI** Callback URL to `https://<cloudfront-domain>/home.html` and Sign-out URL to `https://<cloudfront-domain>/index.html`.
   - **Lambda `ALLOWED_ORIGIN`** to `https://<cloudfront-domain>` (no quotes, no trailing slash), and **API Gateway CORS / Gateway Responses** (`DEFAULT_4XX` / `DEFAULT_5XX`) to `'https://<cloudfront-domain>'` (wrapped in single quotes, no trailing slash), then redeploy the API Gateway `prod` stage!

### 6B. Option 2 — Local Static Preview (Optional)
From the project root, serve `frontend/` on port `3000` with any static file server (e.g., `npx serve frontend -l 3000`), then open `http://localhost:3000`.

---

## Step 7: Test Two-User Data Isolation

1. **User A (Normal Browser Window):**
   - Open `http://localhost:3000`, click **Sign Up**, create `userA@example.com`, enter the email verification code, and sign in.
   - You will be redirected to `/home.html`. Create a task titled `"User A Private Task"`.
   - Open DevTools -> **Console** and run:
     ```js
     JSON.parse(atob(localStorage.getItem('aura_id_token').split('.')[1])).sub
     ```
     Note User A's `sub` UUID and the task `id` returned by `POST /tasks` in the **Network** tab.
2. **User B (Incognito / Private Window):**
   - Open `http://localhost:3000` in an Incognito window, click **Sign Up**, register `userB@example.com`, and verify email.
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

## Common Pitfalls

1. **CORS errors hiding `401` / `403` / `500` responses:**
   - API Gateway rejects expired/missing tokens before invoking Lambda. If **Gateway Responses** (`DEFAULT_4XX` / `DEFAULT_5XX`) do not include `Access-Control-Allow-Origin` and `Access-Control-Allow-Headers`, the browser blocks the error response as a CORS error and `authModel.js` cannot detect the `401` to trigger logout.
2. **Attaching the Authorizer to `OPTIONS`:**
   - Leave `OPTIONS` methods set to **Authorization: None**. Browser CORS preflight requests do not carry `Authorization` headers.
3. **Using Access Token instead of ID Token:**
   - A standard API Gateway Cognito User Pool Authorizer expects the **ID token** (`id_token`) when custom OAuth resource server scopes are not configured. `authModel.js` sends `id_token` automatically.
4. **Forgetting to redeploy API Gateway:**
   - Any change to methods, authorizers, CORS, or Gateway Responses requires clicking **Deploy API -> `prod`** before taking effect.
5. **Cognito `redirect_mismatch` errors:**
   - Callback and Sign-out URLs in Cognito App Client settings must match `REDIRECT_URI` and `LOGOUT_URI` in `frontend/config.js` character-for-character (protocol, port, and exact path).
6. **App Client generated with a Secret:**
   - Browser PKCE token exchange (`/oauth2/token`) fails with `invalid_client` if the Cognito App Client has a client secret. Always create it as a **Public client** with no secret.
