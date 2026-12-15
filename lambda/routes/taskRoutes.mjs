import { response } from '../utils/http.mjs';
import { defaultDocClient } from '../models/taskModel.mjs';
import {
  listTasks,
  createTask,
  importTasks,
  updateTask,
  deleteTask
} from '../controllers/taskController.mjs';

export function createTaskRouter(docClient = defaultDocClient) {
  return async (event) => {
    const method = event.httpMethod;

    if (method === 'OPTIONS') {
      return response(204, undefined);
    }

    const userId = event.requestContext?.authorizer?.claims?.sub;
    if (!userId) {
      return response(401, { error: 'Unauthorized: missing verified user claim' });
    }

    const resource = event.resource || event.path || '';
    const taskId = event.pathParameters?.id ? decodeURIComponent(event.pathParameters.id) : null;

    try {
      if (method === 'GET' && resource.endsWith('/tasks')) {
        return await listTasks(docClient, userId);
      }

      if (method === 'POST' && resource.endsWith('/tasks/import')) {
        return await importTasks(docClient, userId, event.body);
      }

      if (method === 'POST' && resource.endsWith('/tasks')) {
        return await createTask(docClient, userId, event.body);
      }

      if (method === 'PUT' && taskId) {
        return await updateTask(docClient, userId, taskId, event.body);
      }

      if (method === 'DELETE' && taskId) {
        return await deleteTask(docClient, userId, taskId);
      }

      return response(405, { error: `Method or route not allowed: ${method} ${resource}` });
    } catch (err) {
      if (err.statusCode) {
        return response(err.statusCode, { error: err.message });
      }
      console.error('Unhandled Lambda error:', err);
      return response(500, { error: 'Internal server error' });
    }
  };
}
