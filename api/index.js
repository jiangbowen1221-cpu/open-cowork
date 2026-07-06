const path = require('node:path');

const localSecretsPath = path.join(__dirname, '..', 'license-server', 'vercel-secrets.local.js');

let localSecrets = {};
try {
  localSecrets = require(localSecretsPath);
} catch {
  localSecrets = {};
}

if (!process.env.YUMA_LICENSE_ADMIN_TOKEN && localSecrets.adminToken) {
  process.env.YUMA_LICENSE_ADMIN_TOKEN = localSecrets.adminToken;
}

if (!process.env.YUMA_LICENSE_PRIVATE_KEY && localSecrets.privateKey) {
  process.env.YUMA_LICENSE_PRIVATE_KEY = localSecrets.privateKey;
}

process.env.YUMA_LICENSE_DB ||= path.join('/tmp', 'aladdin-license-server.json');
process.env.YUMA_LICENSE_HOST ||= '0.0.0.0';
process.env.YUMA_LICENSE_SERVERLESS = '1';

const { route } = require('../license-server/server.js');

module.exports = route;
