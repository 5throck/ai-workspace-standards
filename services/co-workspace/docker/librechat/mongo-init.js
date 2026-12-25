// Runs once, when the data volume is empty (/docker-entrypoint-initdb.d): one application user
// that may read and write the LibreChat database and nothing else.
const password = process.env.MONGO_APP_PASSWORD;
if (!password || password.length < 24) throw new Error("MONGO_APP_PASSWORD must hold at least 24 characters");
db.getSiblingDB("LibreChat").createUser({
  user: "librechat",
  pwd: password,
  roles: [{ role: "readWrite", db: "LibreChat" }],
});
