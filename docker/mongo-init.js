// Runs once on first start of the mongo container (mongosh). Creates a least-privilege app user.
db = db.getSiblingDB("encryptsecret");
db.createUser({
  user: "encryptsecret",
  pwd: process.env.APP_DB_PASSWORD,
  roles: [{ role: "readWrite", db: "encryptsecret" }],
});
