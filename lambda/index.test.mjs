import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from './index.mjs';

function makeEvent({ method = 'GET', resource = '/tasks', id, sub = 'user-sub-123', body } = {}) {
  return {
    httpMethod: method,
    resource,
    path: id ? `/tasks/${id}` : resource,
    pathParameters: id ? { id } : null,
    requestContext: sub ? { authorizer: { claims: { sub } } } : {},
    body: body === undefined ? undefined : JSON.stringify(body)
  };
}

test('returns 204 for OPTIONS preflight with CORS headers', async () => {
  const handler = createHandler({ send: async () => ({}) });
  const res = await handler({ httpMethod: 'OPTIONS', resource: '/tasks' });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
  assert.ok(res.headers['Access-Control-Allow-Headers'].includes('Authorization'));
});

test('returns 401 when authorizer claims.sub is missing', async () => {
  const handler = createHandler({ send: async () => ({}) });
  const res = await handler(makeEvent({ method: 'GET', sub: null }));
  assert.equal(res.statusCode, 401);
});

test('GET /tasks paginates with LastEvaluatedKey and scopes query to claims.sub', async () => {
  const calls = [];
  const docClient = {
    async send(cmd) {
      calls.push(cmd.input);
      if (!cmd.input.ExclusiveStartKey) {
        return {
          Items: [{ id: 't1', userId: 'user-a', title: 'First' }],
          LastEvaluatedKey: { userId: 'user-a', id: 't1' }
        };
      }
      return {
        Items: [{ id: 't2', userId: 'user-a', title: 'Second' }]
      };
    }
  };

  const handler = createHandler(docClient);
  const res = await handler(makeEvent({ method: 'GET', sub: 'user-a' }));
  assert.equal(res.statusCode, 200);
  const parsed = JSON.parse(res.body);
  assert.equal(parsed.tasks.length, 2);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].ExpressionAttributeValues[':userId'], 'user-a');
  assert.deepEqual(calls[1].ExclusiveStartKey, { userId: 'user-a', id: 't1' });
});

test('POST /tasks ignores body userId and forces claims.sub', async () => {
  let savedItem;
  const docClient = {
    async send(cmd) {
      savedItem = cmd.input.Item;
      return {};
    }
  };

  const handler = createHandler(docClient);
  const res = await handler(
    makeEvent({
      method: 'POST',
      sub: 'real-user',
      body: {
        userId: 'spoofed-user',
        title: '  Buy milk  ',
        category: 'shopping',
        priority: 'high'
      }
    })
  );

  assert.equal(res.statusCode, 201);
  assert.equal(savedItem.userId, 'real-user');
  assert.equal(savedItem.title, 'Buy milk');
  assert.equal(savedItem.category, 'shopping');
  assert.equal(savedItem.priority, 'high');
  assert.ok(savedItem.id.startsWith('todo_'));
});

test('POST /tasks rejects empty title or invalid category with 400', async () => {
  const handler = createHandler({ send: async () => ({}) });

  const emptyTitle = await handler(makeEvent({ method: 'POST', body: { title: '   ' } }));
  assert.equal(emptyTitle.statusCode, 400);

  const badCategory = await handler(
    makeEvent({ method: 'POST', body: { title: 'Test', category: 'invalid' } })
  );
  assert.equal(badCategory.statusCode, 400);
});

test('PUT /tasks/{id} applies allow-list only and scopes Key to claims.sub', async () => {
  let updateInput;
  const docClient = {
    async send(cmd) {
      updateInput = cmd.input;
      return {
        Attributes: {
          id: 'todo_1',
          userId: 'user-a',
          title: 'Updated',
          starred: true
        }
      };
    }
  };

  const handler = createHandler(docClient);
  const res = await handler(
    makeEvent({
      method: 'PUT',
      resource: '/tasks/{id}',
      id: 'todo_1',
      sub: 'user-a',
      body: {
        title: 'Updated',
        starred: true,
        userId: 'evil-user',
        dateCreated: 123
      }
    })
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(updateInput.Key, { userId: 'user-a', id: 'todo_1' });
  assert.equal(updateInput.ConditionExpression, 'attribute_exists(userId) AND attribute_exists(id)');
  assert.equal(updateInput.ExpressionAttributeValues[':userId'], undefined);
  assert.equal(updateInput.ExpressionAttributeValues[':dateCreated'], undefined);
});

test('PUT /tasks/{id} returns 404 when ConditionalCheckFailedException is thrown', async () => {
  const docClient = {
    async send() {
      const err = new Error('Condition failed');
      err.name = 'ConditionalCheckFailedException';
      throw err;
    }
  };

  const handler = createHandler(docClient);
  const res = await handler(
    makeEvent({
      method: 'PUT',
      resource: '/tasks/{id}',
      id: 'missing-id',
      sub: 'user-b',
      body: { completed: true }
    })
  );

  assert.equal(res.statusCode, 404);
});

test('DELETE /tasks/{id} scopes Key to claims.sub and returns 404 if missing', async () => {
  let deleteInput;
  const docClient = {
    async send(cmd) {
      deleteInput = cmd.input;
      const err = new Error('Condition failed');
      err.name = 'ConditionalCheckFailedException';
      throw err;
    }
  };

  const handler = createHandler(docClient);
  const res = await handler(
    makeEvent({
      method: 'DELETE',
      resource: '/tasks/{id}',
      id: 'user-a-task',
      sub: 'user-b'
    })
  );

  assert.deepEqual(deleteInput.Key, { userId: 'user-b', id: 'user-a-task' });
  assert.equal(res.statusCode, 404);
});

test('POST /tasks/import batches writes in chunks of 25 scoped to claims.sub', async () => {
  const batches = [];
  const docClient = {
    async send(cmd) {
      batches.push(cmd.input.RequestItems.Tasks);
      return { UnprocessedItems: {} };
    }
  };

  const tasks = Array.from({ length: 30 }, (_, i) => ({
    id: `legacy_${i}`,
    userId: 'old-or-spoofed',
    title: `Task ${i}`,
    category: 'work',
    priority: 'medium'
  }));

  const handler = createHandler(docClient);
  const res = await handler(
    makeEvent({
      method: 'POST',
      resource: '/tasks/import',
      sub: 'user-import',
      body: { tasks }
    })
  );

  assert.equal(res.statusCode, 200);
  const parsed = JSON.parse(res.body);
  assert.equal(parsed.importedCount, 30);
  assert.equal(batches.length, 2);
  assert.equal(batches[0].length, 25);
  assert.equal(batches[1].length, 5);
  assert.ok(batches[0].every((req) => req.PutRequest.Item.userId === 'user-import'));
});
