import React from 'react';
import { MapContainer, TileLayer, CircleMarker, useMapEvents, useMap } from 'react-leaflet';

export type DeliveryAddress={latitude:number;longitude:number;address:string};
type Saved=DeliveryAddress & {id:string;label:string};
type Api=(path:string,options?:RequestInit)=>Promise<any>;
function PinPicker({point,onPick}:{point:{latitude:number;longitude:number}|null;onPick:(a:number,b:number)=>void}){
  const map=useMapEvents({click:e=>onPick(e.latlng.lat,e.latlng.lng)});
  React.useEffect(()=>{if(point)map.setView([point.latitude,point.longitude],map.getZoom());},[map,point?.latitude,point?.longitude]);
  return point?<CircleMarker center={[point.latitude,point.longitude]} radius={9} pathOptions={{color:'#e74638'}}/>:null;
}
export function AddressBook({api,enabled,value,onChange}:{api:Api;enabled:boolean;value:DeliveryAddress|null;onChange:(v:DeliveryAddress|null)=>void}){
  const [saved,setSaved]=React.useState<Saved[]>([]),[selected,setSelected]=React.useState('');
  const [label,setLabel]=React.useState('Home'),[address,setAddress]=React.useState(value?.address||'');
  const [lat,setLat]=React.useState(value?String(value.latitude):''),[lng,setLng]=React.useState(value?String(value.longitude):'');
  const [message,setMessage]=React.useState(''),[map,setMap]=React.useState(false),[saving,setSaving]=React.useState(false);
  const dirty=React.useRef(false),initialValue=React.useRef(value);
  const refresh=React.useCallback(async()=>{
    if(!enabled)return [] as Saved[];
    const rows:Saved[]=await api('/api/checkout/addresses');setSaved(rows);return rows;
  },[api,enabled]);
  function choose(a:Saved){
    dirty.current=true;setSelected(a.id);setLabel(a.label);setAddress(a.address);setLat(String(a.latitude));setLng(String(a.longitude));
    onChange({address:a.address,latitude:a.latitude,longitude:a.longitude});setMessage('Saved address selected.');
  }
  React.useEffect(()=>{
    let active=true;
    if(enabled)void refresh().then(rows=>{
      if(!active||dirty.current)return;
      const match=initialValue.current?rows.find(a=>a.address===initialValue.current?.address&&a.latitude===initialValue.current.latitude&&a.longitude===initialValue.current.longitude):rows[0];
      if(match)choose(match);
    }).catch(()=>{if(active)setMessage('Saved addresses could not be loaded. You can still enter an address.');});
    return ()=>{active=false;};
  },[refresh,enabled]);
  function point(a:string,b:string){
    const latitude=Number(a),longitude=Number(b);
    return a.trim()&&b.trim()&&Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180?{latitude,longitude}:null;
  }
  function update(a:string,b:string,text:string){
    dirty.current=true;setMessage('');setLat(a);setLng(b);setAddress(text);
    const pin=point(a,b);onChange(pin&&text.trim().length>=5?{...pin,address:text.trim()}:null);
  }
  function locate(){
    setMessage('');
    if(!navigator.geolocation){setMessage('Location is unavailable. Choose a map pin instead.');return;}
    navigator.geolocation.getCurrentPosition(p=>update(String(p.coords.latitude),String(p.coords.longitude),address),
      ()=>setMessage('Location unavailable. Choose a map pin or enter coordinates.'),{timeout:10000});
  }
  async function save(){
    const pin=point(lat,lng);
    if(address.trim().length<5){setMessage('Enter the street, building or landmark before saving.');return;}
    if(!pin){setMessage('Choose a map pin or enter valid coordinates before saving.');return;}
    setSaving(true);setMessage('');
    try {
      const row:Saved=await api('/api/checkout/addresses'+(selected?'/'+selected:''),{
        method:selected?'PUT':'POST',body:JSON.stringify({...pin,address:address.trim(),label})});
      setSelected(row.id);onChange({...pin,address:address.trim()});await refresh();setMessage('Address saved.');
    }catch(e){setMessage(e instanceof Error?e.message:'Could not save address');}finally{setSaving(false);}
  }
  function newAddress(){
    dirty.current=true;setSelected('');setLabel('Home');setAddress('');setLat('');setLng('');onChange(null);setMessage('');
  }
  return <div className="address-book"><h3>Delivery address</h3>
    {!!saved.length&&<div className="saved-addresses">{saved.map(a=><div key={a.id}>
      <button type="button" className="outline" aria-pressed={selected===a.id} onClick={()=>choose(a)}>{a.label} · {a.address}</button>
      <button type="button" aria-label={'Delete '+a.label} onClick={()=>void api('/api/checkout/addresses/'+a.id,{method:'DELETE'}).then(async()=>{
        if(selected===a.id)newAddress();await refresh();setMessage('Address deleted.');
      }).catch(e=>setMessage(e.message))}>×</button>
    </div>)}</div>}
    {selected&&<button type="button" className="outline" onClick={newAddress}>Add another address</button>}
    <label>Address label<select value={label} onChange={e=>{dirty.current=true;setLabel(e.target.value);setMessage('');}}>
      {!['Home','Work','Other'].includes(label)&&<option>{label}</option>}<option>Home</option><option>Work</option><option>Other</option></select></label>
    <label>Street, building and landmark<input value={address} maxLength={500} onChange={e=>update(lat,lng,e.target.value)} placeholder="Flat, street, area, landmark"/></label>
    <div className="workflow-actions"><button type="button" className="outline" onClick={locate}>Use my location</button>
      <button type="button" className="outline" onClick={()=>setMap(!map)}>{map?'Hide map':'Choose map pin'}</button></div>
    {map&&<div className="address-map"><MapContainer center={point(lat,lng)?[Number(lat),Number(lng)]:[23.2599,77.4126]} zoom={13}>
      <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
      <PinPicker point={point(lat,lng)} onPick={(a,b)=>update(String(a),String(b),address)}/></MapContainer></div>}
    <details><summary>Coordinates</summary><label>Latitude<input type="number" step="any" value={lat} onChange={e=>update(e.target.value,lng,address)}/></label>
      <label>Longitude<input type="number" step="any" value={lng} onChange={e=>update(lat,e.target.value,address)}/></label></details>
    {enabled&&<button type="button" className="outline" disabled={saving} onClick={()=>void save()}>{saving?'Saving…':selected?'Save changes':'Save address'}</button>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
