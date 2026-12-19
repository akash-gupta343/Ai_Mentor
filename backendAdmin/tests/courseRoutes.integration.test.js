import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

import { sequelize } from "../config/db.js";
import { Admin, Course } from "../models/index.js";

let server;
let baseUrl;
let adminToken;
let testCourse;

const JWT_SECRET = process.env.JWT_SECRET || "integration-test-secret";

before(async () => {
  process.env.JWT_SECRET ||= JWT_SECRET;

  const { default: app } = await import("../server.js");

  await sequelize.authenticate();
  await sequelize.sync({ force: true });

  const admin = await Admin.create({
    name: "Integration Test Admin",
    email: "integration-test@example.com",
    password: "test-password-123",
    role: "admin",
    status: "active",
  });

  testCourse = await Course.create({
    title: "Integration Testing Course",
    category: "Technology",
    priceValue: 999,
    currency: "INR",
  });

  adminToken = jwt.sign({ id: admin.id }, JWT_SECRET, { expiresIn: "1h" });

  server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.once("error", reject);

    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

const sendRequest = async (method, path, body, token = adminToken) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const data = await response.json();

  return {
    status: response.status,
    data,
  };
};

test("GET /api/admin/courses/:id should return a course", async () => {
  const response = await sendRequest("GET", `/api/admin/courses/${testCourse.id}`);

  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.equal(response.data.data.id, testCourse.id);
  assert.equal(response.data.data.title, "Integration Testing Course");
});

test("PUT /api/admin/courses/:id should update a course", async () => {
  const response = await sendRequest("PUT", `/api/admin/courses/${testCourse.id}`, {
    title: "Updated Integration Course",
    priceValue: 1499,
  });

  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.equal(response.data.data.title, "Updated Integration Course");
  assert.equal(response.data.data.priceValue, 1499);

  const updatedCourse = await Course.findByPk(testCourse.id);

  assert.equal(updatedCourse.title, "Updated Integration Course");
  assert.equal(updatedCourse.priceValue, 1499);
});

test("GET /api/admin/courses/:id should reject unauthenticated requests", async () => {
  const response = await sendRequest("GET", `/api/admin/courses/${testCourse.id}`, undefined, null);

  assert.equal(response.status, 401);
  assert.equal(response.data.message, "Not authorized to access this route");
});

after(async () => {
  if (server) {
    server.closeIdleConnections();

    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  await sequelize.close();
});
