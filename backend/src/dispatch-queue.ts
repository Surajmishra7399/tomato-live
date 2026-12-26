import { Queue, type ConnectionOptions } from 'bullmq';

export const dispatchQueueName=process.env.DISPATCH_QUEUE_NAME || 'tomato-dispatch';
export function redisConnection(worker=false): ConnectionOptions {
  const url = new URL(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
  return {
    host:url.hostname, port:Number(url.port)||6379,
    username:url.username?decodeURIComponent(url.username):undefined,
    password:url.password?decodeURIComponent(url.password):undefined,
    db:Number(url.pathname.slice(1))||0,
    ...(url.protocol==='rediss:'?{tls:{}}:{}),
    maxRetriesPerRequest:worker?null:1, connectTimeout:2000,
  };
}

let queue: Queue | undefined;
export function dispatchQueue() {
  if (!queue) {
    queue = new Queue(dispatchQueueName, {connection:redisConnection(), defaultJobOptions:{
      attempts:3, backoff:{type:'exponential',delay:1000},
      removeOnComplete:true, removeOnFail:100,
    }});
    queue.on('error', error=>console.error('Dispatch queue:',error.message));
  }
  return queue;
}

export async function enqueueDispatch(orderId:string) {
  await dispatchQueue().add('order',{orderId},{jobId:`dispatch-${orderId}`});
}
