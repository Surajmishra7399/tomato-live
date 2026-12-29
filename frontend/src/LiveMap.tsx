import React from 'react';
import { MapContainer, TileLayer, CircleMarker, Popup, Polyline, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

type Point={latitude:number;longitude:number;label:string;weight?:number};
function Recenter({points}:{points:Point[]}) {
  const map=useMap(),signature=points.map(p=>p.latitude.toFixed(2)+','+p.longitude.toFixed(2)).join('|');
  React.useEffect(()=>{
    if(points.length===1)map.setView([points[0].latitude,points[0].longitude],13);
    else if(points.length>1)map.fitBounds(points.map(p=>[p.latitude,p.longitude] as [number,number]),{padding:[24,24],maxZoom:15});
    // Refit when the visible area changes.
  },[map,signature]);
  return null;
}
export function LiveMap({points,connect=false}:{points:Point[];connect?:boolean}) {
  const valid=points.filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));
  if(!valid.length)return <p>Map coordinates are unavailable.</p>;
  return <div className="live-map"><MapContainer center={[valid[0].latitude,valid[0].longitude]} zoom={13} scrollWheelZoom={false}>
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
    <Recenter points={valid}/>
    {connect&&valid.length>1&&<Polyline positions={valid.map(p=>[p.latitude,p.longitude] as [number,number])} pathOptions={{color:'#e34b3f',dashArray:'5 8'}}/>}
    {valid.map((p,i)=><CircleMarker key={p.label+i} center={[p.latitude,p.longitude]} radius={Math.min(24,8+Math.sqrt(p.weight||0)*2)}
      pathOptions={{color:'#b62e28',fillColor:'#ef5a46',fillOpacity:.75}}><Popup>{p.label}</Popup></CircleMarker>)}
  </MapContainer></div>;
}

export function TrackingStream({id}:{id:string}) {
  const [data,setData]=React.useState<any>(null),[state,setState]=React.useState('Connecting');
  React.useEffect(()=>{
    const controller=new AbortController();
    const pause=()=>new Promise<void>(resolve=>{const timer=window.setTimeout(resolve,3000);
      controller.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});
    async function run() {
      while(!controller.signal.aborted) {
        try {
          const base=(import.meta.env.VITE_API_URL||'') as string,token=localStorage.getItem('tomato-token');
          const response=await fetch(base+'/api/orders/'+id+'/track',{headers:{Authorization:'Bearer '+token},signal:controller.signal});
          if(!response.ok||!response.body)throw new Error('Tracking unavailable');
          const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
          while(!controller.signal.aborted) {
            const chunk=await reader.read();if(chunk.done)break;
            buffer+=decoder.decode(chunk.value,{stream:true});
            let end:number;
            while((end=buffer.indexOf('\n\n'))>=0) {
              const event=buffer.slice(0,end);buffer=buffer.slice(end+2);
              const line=event.split('\n').find(l=>l.startsWith('data: '));
              if(line){const next=JSON.parse(line.slice(6));setData(next);setState('Live');
                if(['DELIVERED','CANCELLED'].includes(next.status))return;}
            }
          }
        } catch {if(controller.signal.aborted)return;}
        if(!controller.signal.aborted){setState('Reconnecting');await pause();}
      }
    }
    void run();return ()=>controller.abort();
  },[id]);
  const points:Point[]=[];
  if(data?.pickup?.latitude!=null&&data.pickup.longitude!=null)points.push({...data.pickup,label:'Restaurant'});
  if(data?.location_fresh&&data.latitude!=null&&data.longitude!=null)points.push({latitude:data.latitude,longitude:data.longitude,label:'Rider'});
  if(data?.dropoff?.latitude!=null&&data.dropoff.longitude!=null)points.push({...data.dropoff,label:'Delivery location'});
  return <div className="tracking-stream">
    <p>{state} {data&&'· '+data.status.replace(/_/g,' ')}</p>
    {data&&<><ol className="tracking-timeline">{['PLACED','ACCEPTED','PREPARING','READY','ASSIGNED','PICKED_UP','DELIVERED'].map((s,i,all)=><li key={s} className={data.status!=='CANCELLED'&&i<=all.indexOf(data.status)?'reached':''} aria-current={data.status===s?'step':undefined}>{s.replace(/_/g,' ').toLowerCase()}</li>)}</ol>
      {data.status==='CANCELLED'&&<p>Order cancelled</p>}
      {data.eta?.predicted_eta_minutes!=null&&<p>Estimated total {data.eta.predicted_eta_minutes} min · {data.eta.method}</p>}
      {!data.location_fresh&&<small>No recent rider location is available.</small>}
      <LiveMap points={points}/></>}
  </div>;
}
