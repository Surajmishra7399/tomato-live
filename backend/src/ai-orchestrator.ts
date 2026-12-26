import type { Pool } from 'pg';
import { z } from 'zod';
import { configuredProvider, type ChatMessage, type ToolSpec } from './ai-provider.js';
import { foodFilters, orderEvidence, searchFood } from './ai-data.js';
import { demandForecast, operationsInsights } from './forecast.js';

type Actor={id:string;role:string};
const orderArg=z.object({orderId:z.string().uuid()});
const orderSpec={type:'object',properties:{orderId:{type:'string'}},required:['orderId'],additionalProperties:false};
const foodSpec={type:'object',properties:{term:{type:'string'},category:{type:'string'},vegetarian:{type:'boolean'},
  spicy:{type:'boolean'},maxPrice:{type:'number'},latitude:{type:'number'},longitude:{type:'number'}},additionalProperties:false};
const orderTools:Record<string,string>={
  getOrderStatus:'Current order status and recorded timeline',
  getOrderPaymentStatus:'Recorded payment status',
  getRiderLocation:'Latest rider location and freshness',
  getEstimatedArrival:'Estimated arrival and method',
  getDelayReason:'Observed delay information, when available',
  getRestaurantPreparationStatus:'Kitchen preparation status and timeline'
};
const specs:ToolSpec[]=[
  {name:'searchFood',description:'Search available menu items in the live catalog using validated filters.',parameters:foodSpec},
  ...Object.entries(orderTools).map(([name,description])=>({name,description,parameters:orderSpec})),
  ...Object.entries({
    getWorkspaceSummary:'Read the current staff member’s operational summary.',
    getDemandForecast:'Read city or owned restaurant demand forecasts.',
    getOperationsInsights:'Read observed city demand areas and duration categories for administrators.',
    getMenuPerformance:'Read delivered dish sales for the current restaurant.',
    getPreparationPriorities:'Read the current restaurant’s pending preparation queue.',
    getRiderWorkload:'Read the current rider’s active workload.'
  }).map(([name,description])=>({name,description,parameters:{type:'object',properties:{},additionalProperties:false}}))
];
export async function workspaceSummary(pool:Pool,actor:Actor) {
  if (actor.role==='RESTAURANT') {
    const r=await pool.query(`SELECT o.status,count(*)::int AS orders,coalesce(sum(o.total_cents),0) AS value_cents
      FROM orders o JOIN restaurants r ON r.id=o.restaurant_id WHERE r.owner_id=$1 GROUP BY o.status`,[actor.id]);
    return {orders:r.rows};
  }
  if (actor.role==='RIDER') {
    const r=await pool.query(`SELECT a.state,count(*)::int AS orders FROM assignments a JOIN riders r ON r.id=a.rider_id
      WHERE r.user_id=$1 GROUP BY a.state`,[actor.id]);return {deliveries:r.rows};
  }
  if (actor.role==='ADMIN') {
    const r=await pool.query(`SELECT status,count(*)::int AS orders FROM orders
      WHERE created_at>now()-interval '24 hours' GROUP BY status`);return {last24Hours:r.rows};
  }
  return null;
}
export async function orchestrate(pool:Pool,actor:Actor,question:string,orderId?:string) {
  const provider=configuredProvider();
  if (!provider) throw new Error('AI_NOT_CONFIGURED');
  const started=Date.now(),items=new Map<string,any>();
  const messages:ChatMessage[]=[
    {role:'system',content:'You are Tomato Live. Use the provided tools for all facts about food, orders and operations. '+
      'Only describe returned facts. State when data is missing or stale. Never claim an action was taken. '+
      'For order questions call the relevant tools. For food suggestions search the catalog. '+
      (orderId?'The user selected order '+orderId+'. ':'')+'Current role is '+actor.role+'.'},
    {role:'user',content:question}
  ];
  let outcome='failed';
  try {
    for (let round=0;round<5;round++) {
      const response=await provider.complete(messages,specs);
      const calls=response.tool_calls||[];
      if (!calls.length) {
        if (!response.content) throw new Error('AI_EMPTY_RESPONSE');
        if (messages.length===2) throw new Error('AI_TOOL_REQUIRED');
        outcome='ok';return {answer:response.content,items:[...items.values()],mode:'provider'};
      }
      if (calls.length>6) throw new Error('AI_TOOL_LIMIT');
      messages.push(response);
      for (const call of calls) {
        let result:unknown={error:'Unknown tool'};
        try {
          const args=JSON.parse(call.function.arguments||'{}'),name=call.function.name;
          if (name==='searchFood') {
            const filters=foodFilters.parse(args);
            const rows=await searchFood(pool,filters,actor.role==='CUSTOMER'?actor.id:undefined);
            rows.forEach(row=>items.set(row.id,row));result=rows;
          } else if (name in orderTools) {
            const {orderId:id}=orderArg.parse(args);
            const evidence=await orderEvidence(pool,id,actor);
            if (!evidence) result={error:'Order not found'};
            else if (name==='getOrderPaymentStatus') result={status:evidence.payment_status||'UNCONFIRMED'};
            else if (name==='getRiderLocation') result={fresh:evidence.location_fresh,latitude:evidence.rider_latitude,longitude:evidence.rider_longitude,lastSeen:evidence.last_seen_at};
            else if (name==='getEstimatedArrival') result=evidence.eta;
            else if (name==='getDelayReason') result={status:evidence.status,delay:evidence.delay,estimate:evidence.eta};
            else if (name==='getRestaurantPreparationStatus') result={status:evidence.status,events:evidence.events,preparation:evidence.preparation};
            else result={id:evidence.id,status:evidence.status,restaurant:evidence.restaurant,events:evidence.events};
          } else if (name==='getWorkspaceSummary') {
            z.object({}).strict().parse(args);
            result=await workspaceSummary(pool,actor)||{error:'Unavailable for this account'};
          } else if (['getDemandForecast','getOperationsInsights','getMenuPerformance','getPreparationPriorities','getRiderWorkload'].includes(name)) {
            z.object({}).strict().parse(args);
            if(name==='getDemandForecast'&&actor.role==='ADMIN')result=await demandForecast(pool);
            else if(name==='getDemandForecast'&&actor.role==='RESTAURANT') {
              const r=await pool.query('SELECT id FROM restaurants WHERE owner_id=$1 ORDER BY created_at LIMIT 1',[actor.id]);
              result=r.rowCount?await demandForecast(pool,r.rows[0].id):{error:'Kitchen not configured'};
            } else if(name==='getOperationsInsights'&&actor.role==='ADMIN')result=await operationsInsights(pool);
            else if(name==='getMenuPerformance'&&actor.role==='RESTAURANT') {
              result=(await pool.query(`SELECT m.name,sum(i.quantity)::int AS sold,sum(i.quantity*i.unit_price_cents) AS revenue_cents
                FROM menu_items m JOIN restaurants r ON r.id=m.restaurant_id JOIN order_items i ON i.menu_item_id=m.id
                JOIN orders o ON o.id=i.order_id WHERE r.owner_id=$1 AND o.status='DELIVERED' GROUP BY m.id ORDER BY sold DESC`,[actor.id])).rows;
            } else if(name==='getPreparationPriorities'&&actor.role==='RESTAURANT') {
              result=(await pool.query(`SELECT o.id,o.status,o.created_at FROM orders o JOIN restaurants r ON r.id=o.restaurant_id
                WHERE r.owner_id=$1 AND o.status IN ('PLACED','ACCEPTED','PREPARING') ORDER BY o.created_at LIMIT 50`,[actor.id])).rows;
            } else if(name==='getRiderWorkload'&&actor.role==='RIDER') {
              result=(await pool.query(`SELECT o.id,o.status,o.created_at FROM assignments a JOIN riders r ON r.id=a.rider_id
                JOIN orders o ON o.id=a.order_id WHERE r.user_id=$1 AND a.state='ACCEPTED' ORDER BY o.created_at`,[actor.id])).rows;
            } else result={error:'Unavailable for this account'};
          }
        } catch { result={error:'Tool request could not be completed'}; }
        messages.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(result)});
      }
    }
    throw new Error('AI_TOOL_LIMIT');
  } finally {
    await pool.query('INSERT INTO ai_runs(user_id,module,provider,outcome,duration_ms) VALUES($1,$2,$3,$4,$5)',
      [actor.id,'assistant',provider.name,outcome,Date.now()-started]).catch(()=>{});
  }
}
