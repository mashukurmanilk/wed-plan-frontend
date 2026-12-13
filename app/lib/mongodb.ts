import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_DIRECT_URI || process.env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI environment variable is not set.");

const globalWithMongo = globalThis as typeof globalThis & {
  _wedPlanMongo?: { client: MongoClient; connecting?: Promise<MongoClient> };
};

// Reuse the pool across requests in development and warm Vercel instances.
const mongo = globalWithMongo._wedPlanMongo ??= {
  client: new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  }),
};

export const mongoClient = mongo.client;

export function connectAuthDatabase(): Promise<MongoClient> {
  // Explicit connect() can reopen a topology closed by an earlier connection
  // failure. Query auto-connect alone does not recover that topology.
  // The driver returns immediately when the pool is already connected.
  if (!mongo.connecting) {
    mongo.connecting = mongo.client.connect().finally(() => {
      mongo.connecting = undefined;
    });
  }
  return mongo.connecting;
}
