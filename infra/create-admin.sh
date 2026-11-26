#!/usr/bin/env bash
# Creates an Admin account directly in DynamoDB (sign-up can only create Students).
#   bash infra/create-admin.sh
# Asks for the name, email and password. The password is typed hidden, hashed with bcrypt
# here, and only the hash is stored. It is never written to a file or committed.
# (Needs backend/identity/node_modules: run "npm install" in backend/identity once.)
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

read -r -p "Admin name: " ADMIN_NAME
read -r -p "Admin email: " ADMIN_EMAIL
if [ -z "$ADMIN_PASSWORD" ]; then
  read -r -s -p "Admin password (min 8, a letter and a number): " ADMIN_PASSWORD
  echo
fi
ADMIN_EMAIL=$(echo "$ADMIN_EMAIL" | tr '[:upper:]' '[:lower:]')

EXISTING=$(aws dynamodb query --table-name eventhub-users --index-name email-index \
  --key-condition-expression "email = :e" \
  --expression-attribute-values "{\":e\":{\"S\":\"$ADMIN_EMAIL\"}}" \
  --query 'Count' --output text)
if [ "$EXISTING" != "0" ]; then
  echo "A user with this email already exists. Make them Admin from the admin page instead."
  exit 1
fi

# Build the DynamoDB item in Node (bcrypt hash, random id). The password is passed through an
# environment variable, not on the command line, so it does not appear in the process list.
ITEM=$(ADMIN_NAME="$ADMIN_NAME" ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_PASSWORD="$ADMIN_PASSWORD" node -e "
const bcrypt = require('./backend/identity/node_modules/bcryptjs');
const { randomUUID } = require('crypto');
const p = process.env.ADMIN_PASSWORD;
if (p.length < 8 || !/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) { console.error('Password too weak.'); process.exit(1); }
const now = new Date().toISOString();
console.log(JSON.stringify({
  id: { S: randomUUID() }, name: { S: process.env.ADMIN_NAME }, email: { S: process.env.ADMIN_EMAIL },
  passwordHash: { S: bcrypt.hashSync(p, 10) }, role: { S: 'Admin' }, status: { S: 'active' }, createdAt: { S: now }
}));
") || exit 1
unset ADMIN_PASSWORD

aws dynamodb put-item --table-name eventhub-users --item "$ITEM" && echo "Admin $ADMIN_EMAIL created."
