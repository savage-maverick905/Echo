import { MongoClient, Collection } from 'mongodb';

const g = globalThis as typeof globalThis & { _echoClient?: Promise<MongoClient>; _echoIdx?: boolean };

export async function getCollection(): Promise<Collection<any>> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  g._echoClient ??= new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 }).connect();
  const client = await g._echoClient.catch((e) => { g._echoClient = undefined; throw e; });
  const col = client.db(process.env.MONGODB_DB || 'hie_echo').collection<any>('messages');
  if (!g._echoIdx) { await col.createIndex({ syncedAt: 1 }); g._echoIdx = true; }
  return col;
}
