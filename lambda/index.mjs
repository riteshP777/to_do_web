import { createTaskRouter } from './routes/taskRoutes.mjs';

export function createHandler(docClient) {
  return createTaskRouter(docClient);
}

export const handler = createHandler();
