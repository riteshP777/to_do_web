import { parseJsonBody, response } from '../utils/http.mjs';
import * as TaskModel from '../models/taskModel.mjs';

export async function listTasks(docClient, userId) {
  const tasks = await TaskModel.listByUser(docClient, userId);
  return response(200, { tasks });
}

export async function createTask(docClient, userId, rawBody) {
  const body = parseJsonBody(rawBody);
  const task = await TaskModel.create(docClient, userId, body);
  return response(201, { task });
}

export async function importTasks(docClient, userId, rawBody) {
  const body = parseJsonBody(rawBody);
  const items = await TaskModel.importBatch(docClient, userId, body.tasks);
  return response(200, { importedCount: items.length, tasks: items });
}

export async function updateTask(docClient, userId, taskId, rawBody) {
  const body = parseJsonBody(rawBody);
  const task = await TaskModel.update(docClient, userId, taskId, body);
  return response(200, { task });
}

export async function deleteTask(docClient, userId, taskId) {
  await TaskModel.remove(docClient, userId, taskId);
  return response(200, { deleted: true, id: taskId });
}
