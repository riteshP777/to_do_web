import crypto from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  QueryCommand,
  PutCommand,
  UpdateCommand,
  DeleteCommand,
  BatchWriteCommand
} from '@aws-sdk/lib-dynamodb';
import { httpError } from '../utils/http.mjs';

const TABLE_NAME = process.env.TABLE_NAME || 'Tasks';

const VALID_CATEGORIES = new Set(['personal', 'work', 'shopping', 'fitness']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const UPDATE_ALLOW_LIST = [
  'title',
  'completed',
  'category',
  'priority',
  'dueDate',
  'starred',
  'dateCompleted'
];

export const defaultDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true }
});

export function validateTaskInput(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 500) {
    throw httpError(400, 'title must be a non-empty string (max 500 chars)');
  }

  const category = input.category ?? 'personal';
  if (!VALID_CATEGORIES.has(category)) {
    throw httpError(400, 'Invalid category');
  }

  const priority = input.priority ?? 'medium';
  if (!VALID_PRIORITIES.has(priority)) {
    throw httpError(400, 'Invalid priority');
  }

  const dueDate = input.dueDate === undefined || input.dueDate === '' ? null : input.dueDate;
  if (dueDate !== null && typeof dueDate !== 'string') {
    throw httpError(400, 'dueDate must be a string or null');
  }

  const completed = Boolean(input.completed ?? false);
  const starred = Boolean(input.starred ?? false);
  const dateCreated =
    typeof input.dateCreated === 'number' && Number.isFinite(input.dateCreated)
      ? input.dateCreated
      : Date.now();
  const dateCompleted = completed
    ? (typeof input.dateCompleted === 'number' && Number.isFinite(input.dateCompleted)
        ? input.dateCompleted
        : Date.now())
    : null;

  return {
    title,
    completed,
    category,
    priority,
    dueDate,
    starred,
    dateCreated,
    dateCompleted
  };
}

export function validateUpdates(body) {
  const updates = {};

  for (const field of UPDATE_ALLOW_LIST) {
    if (!(field in body)) continue;

    const value = body[field];
    if (field === 'title') {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (!trimmed || trimmed.length > 500) {
        throw httpError(400, 'title must be a non-empty string (max 500 chars)');
      }
      updates.title = trimmed;
    } else if (field === 'completed' || field === 'starred') {
      if (typeof value !== 'boolean') {
        throw httpError(400, `${field} must be a boolean`);
      }
      updates[field] = value;
    } else if (field === 'category') {
      if (!VALID_CATEGORIES.has(value)) {
        throw httpError(400, 'Invalid category');
      }
      updates.category = value;
    } else if (field === 'priority') {
      if (!VALID_PRIORITIES.has(value)) {
        throw httpError(400, 'Invalid priority');
      }
      updates.priority = value;
    } else if (field === 'dueDate') {
      const normalized = value === '' ? null : value;
      if (normalized !== null && typeof normalized !== 'string') {
        throw httpError(400, 'dueDate must be a string or null');
      }
      updates.dueDate = normalized;
    } else if (field === 'dateCompleted') {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
        throw httpError(400, 'dateCompleted must be a number or null');
      }
      updates.dateCompleted = value;
    }
  }

  if (Object.keys(updates).length === 0) {
    throw httpError(400, 'No valid updatable fields provided');
  }

  return updates;
}

export async function listByUser(docClient, userId) {
  const tasks = [];
  let exclusiveStartKey;

  do {
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: 'userId = :userId',
        ExpressionAttributeValues: { ':userId': userId },
        ExclusiveStartKey: exclusiveStartKey
      })
    );

    if (result.Items) {
      tasks.push(...result.Items);
    }
    exclusiveStartKey = result.LastEvaluatedKey;
  } while (exclusiveStartKey);

  return tasks;
}

export async function create(docClient, userId, input) {
  const validated = validateTaskInput(input);

  const task = {
    id: `todo_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    ...validated
  };

  await docClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: task,
      ConditionExpression: 'attribute_not_exists(userId) AND attribute_not_exists(id)'
    })
  );

  return task;
}

export async function importBatch(docClient, userId, rawTasks) {
  if (!Array.isArray(rawTasks)) {
    throw httpError(400, 'tasks must be an array');
  }
  if (rawTasks.length > 500) {
    throw httpError(400, 'Maximum 500 tasks per import request');
  }

  const seenIds = new Set();
  const items = [];

  for (const rawTask of rawTasks) {
    if (!rawTask || typeof rawTask !== 'object') continue;
    const validated = validateTaskInput(rawTask);
    const candidateId =
      typeof rawTask.id === 'string' && rawTask.id.trim()
        ? rawTask.id.trim().slice(0, 128)
        : `todo_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

    if (seenIds.has(candidateId)) continue;
    seenIds.add(candidateId);

    items.push({
      id: candidateId,
      userId,
      ...validated
    });
  }

  for (let i = 0; i < items.length; i += 25) {
    let requestItems = {
      [TABLE_NAME]: items.slice(i, i + 25).map((item) => ({
        PutRequest: { Item: item }
      }))
    };

    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await docClient.send(new BatchWriteCommand({ RequestItems: requestItems }));
      const unprocessed = result.UnprocessedItems?.[TABLE_NAME];
      if (!unprocessed || unprocessed.length === 0) break;
      requestItems = { [TABLE_NAME]: unprocessed };
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt));
    }
  }

  return items;
}

export async function update(docClient, userId, taskId, input) {
  const updates = validateUpdates(input);

  const expressionNames = {};
  const expressionValues = {};
  const setClauses = [];

  for (const [key, value] of Object.entries(updates)) {
    const nameKey = `#${key}`;
    const valueKey = `:${key}`;
    expressionNames[nameKey] = key;
    expressionValues[valueKey] = value;
    setClauses.push(`${nameKey} = ${valueKey}`);
  }

  try {
    const result = await docClient.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { userId, id: taskId },
        UpdateExpression: `SET ${setClauses.join(', ')}`,
        ConditionExpression: 'attribute_exists(userId) AND attribute_exists(id)',
        ExpressionAttributeNames: expressionNames,
        ExpressionAttributeValues: expressionValues,
        ReturnValues: 'ALL_NEW'
      })
    );

    return result.Attributes;
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      throw httpError(404, 'Task not found');
    }
    throw err;
  }
}

export async function remove(docClient, userId, taskId) {
  try {
    await docClient.send(
      new DeleteCommand({
        TableName: TABLE_NAME,
        Key: { userId, id: taskId },
        ConditionExpression: 'attribute_exists(userId) AND attribute_exists(id)'
      })
    );
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      throw httpError(404, 'Task not found');
    }
    throw err;
  }
}
