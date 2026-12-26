export function distanceKm(a:number|null,b:number|null,c:number|null,d:number|null):number|null {
  if ([a,b,c,d].some(v=>v==null)) return null;
  const rad=(x:number)=>x*Math.PI/180,lat1=rad(a!),lat2=rad(c!);
  const h=Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(rad(d!-b!)/2)**2;
  return 6371*2*Math.asin(Math.sqrt(Math.min(1,h)));
}
