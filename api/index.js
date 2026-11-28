const server = require("../packages/backend/dist/vercel-app.cjs");

module.exports = server.default || server;
