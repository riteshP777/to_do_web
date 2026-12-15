# Aura Todo

A serverless task manager with categories, priorities, due dates, search, filters, dark/light themes, AWS Cognito authentication, API Gateway + Lambda backend, DynamoDB persistence, and S3 + CloudFront static hosting.

## Project structure (MVC)

```text
frontend/                   Static frontend deployed to S3 + CloudFront
  index.html                Landing page view
  home.html                 Task dashboard view
  config.js                 Cognito & API Gateway configuration
  models/                   Client-side state, API client, and Cognito PKCE auth (authModel.js, taskModel.js)
  views/                    DOM/Canvas renderers (todoView.js, confettiView.js)
  controllers/              UI event coordination (authController.js, todoController.js)
  public/css/               Stylesheets (style.css)

lambda/                     AWS Lambda serverless API (Node.js 20 ESM, AWS SDK v3)
  index.mjs                 AWS Lambda entrypoint (exports createHandler, handler)
  routes/                   API Gateway route & auth dispatch (taskRoutes.mjs)
  controllers/              Request orchestration (taskController.mjs)
  models/                   Task validation & DynamoDB operations (taskModel.mjs)
  utils/                    HTTP response & JSON helpers (http.mjs)
  index.test.mjs            Node.js unit tests
```

## Deployment & Local Preview

See [guide.md](guide.md) for the full AWS setup (DynamoDB, Cognito, Lambda, API Gateway, and S3 + CloudFront).

Before deploying or previewing, update `frontend/config.js` with your Cognito Hosted UI domain, App Client ID, and deployed API Gateway Invoke URL.

To preview `frontend/` locally on port `3000`:

```bash
npx serve frontend -l 3000
```

## Lambda unit tests

```bash
cd lambda
npm install
npm test
```
