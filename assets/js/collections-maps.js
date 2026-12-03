/* Collections maps: public iNaturalist tiles and public Symbiota occurrences.
 * No credentials, private coordinates, or server-side data persistence.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const inatStatus = $('collections-inat-status'), symStatus = $('collections-sym-status');
  if (!window.L) { inatStatus.textContent = symStatus.textContent = 'Interactive map unavailable. Please use the linked source portals.'; return; }

  function baseMap(id) {
    const map = L.map(id, { worldCopyJump: true, maxZoom: 19, scrollWheelZoom: true, preferCanvas: true }).setView([35,-90],3);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }).addTo(map);
    if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(map.getContainer());
    return map;
  }

  // Each group is disjoint; the final group includes non-plant, non-fungal,
  // non-animal observations, including unidentified records where supported.
  const taxa = [
    {name:'Plants', color:'#248a3d', filter:{taxon_id:'47126'}},
    {name:'Fungi', color:'#a349b8', filter:{taxon_id:'47170'}},
    {name:'Animals', color:'#d36a21', filter:{taxon_id:'1'}},
    {name:'Other / unidentified', color:'#2878bc', filter:{without_taxon_id:'47126,47170,1'}}
  ];
  const imap = baseMap('collections-inat-map');
  const legend = $('collections-inat-legend'), modeSelect = $('collections-inat-mode');
  const active = new Set(taxa.map(t=>t.name)), layers = [];
  const inatAttr = '<a href="https://www.inaturalist.org/">iNaturalist contributors</a>';
  let tileError = false;
  function inatLayer(mode, filter) {
    const params = new URLSearchParams({user_id:'brandoncorder',verifiable:'any',...filter});
    const layer = L.tileLayer('https://api.inaturalist.org/v1/'+mode+'/{z}/{x}/{y}.png?'+params,{
      opacity:0.8,maxZoom:19,attribution:inatAttr,updateWhenIdle:true,keepBuffer:1
    }).on('tileerror',()=>{if(!tileError){tileError=true;inatStatus.textContent='Some observation tiles did not load. Try a different zoom or map style.';}});
    layers.push(layer); return layer;
  }
  function refreshInat() {
    layers.splice(0).forEach(layer=>imap.removeLayer(layer));
    tileError=false;
    const mode=modeSelect.value;
    legend.hidden=mode==='all';
    if(mode==='all'){
      inatLayer('colored_heatmap',{}).addTo(imap);
      inatStatus.textContent='All-observation density, without taxonomic color separation.';
      return;
    }
    const endpoint=mode==='taxa'?'colored_heatmap':mode;
    taxa.forEach(t=>{
      if(active.has(t.name))inatLayer(endpoint,{...t.filter,color:t.color}).addTo(imap);
    });
    inatStatus.textContent=active.size?'Live iNaturalist tiles at 80% opacity; overlapping layers may blend.':'Select at least one taxonomic group.';
  }
  taxa.forEach(t=>{
    const label=document.createElement('label'), input=document.createElement('input'), swatch=document.createElement('span'), caption=document.createElement('span');
    input.type='checkbox';input.checked=true;input.setAttribute('aria-label',t.name);
    swatch.className='collections-swatch';swatch.style.backgroundColor=t.color;swatch.setAttribute('aria-hidden','true');
    caption.textContent=t.name;label.append(input,swatch,caption);legend.append(label);
    input.addEventListener('change',()=>{if(input.checked)active.add(t.name);else active.delete(t.name);refreshInat();});
  });
  modeSelect.addEventListener('change',refreshInat);refreshInat();

  // Symbiota is federated. "All" means the listed portals, not the entire
  // worldwide Symbiota network. The source status makes gaps explicit.
  const portals=[
    {id:'bryo',name:'Bryophyte Portal',base:'https://bryophyteportal.org/portal',color:'#487e46'},
    {id:'seinet',name:'SEINet',base:'https://swbiodiversity.org/seinet',color:'#2674a6'},
    {id:'sernec',name:'SERNEC',base:'https://sernecportal.org/portal',color:'#2674a6'},
    {id:'myco',name:'MyCoPortal',base:'https://mycoportal.org/portal',color:'#a349b8'},
    {id:'lichen',name:'Lichen Portal',base:'https://lichenportal.org/cnalh',color:'#b28a26'}
  ];
  const smap=baseMap('collections-sym-map'), markers=L.featureGroup().addTo(smap);
  const sources=$('collections-sym-sources'), bryoButton=$('collections-sym-bryo'), allButton=$('collections-sym-all'), reload=$('collections-sym-reload');
  const cache=new Map(), inFlight=new Map();
  let scope='bryo', requestVersion=0, started=false;
  const text=v=>String(v==null?'':v).trim();
  const normal=v=>text(v).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const aliases=['Brandon Corder','Brandon D. Corder','Brandon David Corder','Corder, Brandon','Corder, Brandon D.','B. D. Corder','B. Corder','Corder, B. D.','Corder, B.'].map(normal);
  const plausible=v=>aliases.some(n=>(' '+normal(v)+' ').includes(' '+n+' '));
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function coords(r){
    // Respect explicit restrictions and omit missing or invalid coordinates.
    if(text(r.informationWithheld)||text(r.informationwithheld)||
      (text(r.recordSecurity??r.recordsecurity)&&text(r.recordSecurity??r.recordsecurity)!=='0'))return null;
    const a=r.decimalLatitude??r.decimallatitude, b=r.decimalLongitude??r.decimallongitude;
    if(!text(a)||!text(b))return null;
    const lat=Number(a),lon=Number(b);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180||(lat===0&&lon===0))return null;
    return [Math.round(lat*10)/10,Math.round(lon*10)/10];
  }
  function recordKey(r,p){
    // GUID first; then institution + catalog number when a GUID is absent.
    // Never collapse distinct physical vouchers just because collector numbers match.
    const guid=text(r.occurrenceID||r.occurrenceid);
    if(guid)return 'guid:'+guid.toLowerCase();
    const inst=text(r.institutionCode||r.institutioncode), catalog=text(r.catalogNumber||r.catalognumber);
    const collection=text(r.collectionCode||r.collectioncode);
    if(inst&&catalog)return 'catalog:'+normal(inst)+'|'+normal(collection)+'|'+catalog;
    const id=text(r.occid||r.occurrencePK||r.recordID);
    return id?p.id+':'+id:null;
  }
  async function fetchJSON(url){
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),15000);
    try{
      const resp=await fetch(url,{credentials:'omit',signal:controller.signal});
      if(!resp.ok)throw Error('HTTP '+resp.status);
      return await resp.json();
    }finally{clearTimeout(timer);}
  }
  function getPortal(p,force){
    if(inFlight.has(p.id))return inFlight.get(p.id);
    if(!force&&cache.has(p.id))return Promise.resolve(cache.get(p.id));
    const promise=(async()=>{
      const rows=new Map();let scanned=0,capped=false,error='';
      try{
        // Same collector query as the original /test/ bryophyte map.
        for(let offset=0;offset<3000;offset+=300){
          const q=new URLSearchParams({recordedBy:'Brandon Corder',limit:'300',offset:String(offset)});
          const data=await fetchJSON(p.base+'/api/v2/occurrence?'+q);
          if(!Array.isArray(data.results))throw Error('Unexpected API response');
          scanned+=data.results.length;
          for(const r of data.results){
            if(!plausible(r.recordedBy||r.recordedby))continue;
            const key=recordKey(r,p), location=coords(r);
            if(!key||!location)continue;
            // Retain only fields needed for the map, never raw exact locations.
            rows.set(key,{key,location,portal:p,id:text(r.occid||r.occurrencePK),name:text(r.scientificName||r.sciname||r.scientificname)||'Unidentified specimen',
              collector:text(r.recordedBy||r.recordedby),number:text(r.recordNumber||r.recordnumber),
              institution:text(r.institutionCode||r.institutioncode),catalog:text(r.catalogNumber||r.catalognumber),date:text(r.eventDate||r.eventdate)});
          }
          if(data.endOfRecords||data.results.length<300||(Number(data.count)>0&&scanned>=Number(data.count)))break;
          if(offset===2700)capped=true;else await delay(400);
        }
      }catch(e){error=e.name==='AbortError'?'Request timed out':e.message||'Request failed';}
      const result={portal:p,rows:Array.from(rows.values()),scanned,capped,error};
      if(!error)cache.set(p.id,result);
      return result;
    })();
    inFlight.set(p.id,promise);
    promise.finally(()=>inFlight.delete(p.id));
    return promise;
  }
  function render(results,fit){
    markers.clearLayers();sources.replaceChildren();
    const unique=new Map();
    results.forEach(result=>{
      const p=result.portal, li=document.createElement('li'), a=document.createElement('a');
      a.href=p.base+'/collections/index.php';a.textContent=p.name;a.target='_blank';a.rel='noopener';li.append(a);
      li.append(document.createTextNode(': '+result.rows.length.toLocaleString()+' mappable candidates'+(result.capped?' (test cap reached)':'')+(result.error?' — incomplete: '+result.error:'')+'.'));
      sources.append(li);
      result.rows.forEach(r=>{if(!unique.has(r.key))unique.set(r.key,r);});
    });
    unique.forEach(r=>{
      const box=document.createElement('div'), title=document.createElement('strong');
      title.textContent=r.name;box.append(title);
      [r.collector,r.number,r.institution,r.catalog,r.date,r.portal.name].filter(Boolean).forEach(value=>{
        const div=document.createElement('div');div.textContent=value;box.append(div);
      });
      if(/^\d+$/.test(r.id)){
        const link=document.createElement('a');link.href=r.portal.base+'/collections/individual/index.php?occid='+r.id;
        link.textContent='Open specimen record';link.target='_blank';link.rel='noopener';box.append(link);
      }
      L.circleMarker(r.location,{radius:5,color:r.portal.color,weight:1,fillColor:r.portal.color,fillOpacity:.8}).bindPopup(box).addTo(markers);
    });
    if(fit&&unique.size)smap.fitBounds(markers.getBounds(),{padding:[24,24],maxZoom:7});
    return unique.size;
  }
  async function load(scopeValue,force=false){
    started=true;scope=scopeValue;const version=++requestVersion;
    bryoButton.setAttribute('aria-pressed',String(scope==='bryo'));
    allButton.setAttribute('aria-pressed',String(scope==='all'));
    const selected=scope==='bryo'?portals.slice(0,1):portals;
    markers.clearLayers();sources.replaceChildren();reload.disabled=true;
    symStatus.textContent='Loading '+selected.length+' Symbiota portal'+(selected.length===1?'':'s')+'…';
    const results=[];
    // Two portals at a time, so a single slow portal does not block all others.
    for(let i=0;i<selected.length;i+=2){
      const batch=selected.slice(i,i+2);
      await Promise.all(batch.map(async p=>{
        const result=await getPortal(p,force);
        if(version!==requestVersion)return;
        results.push(result);
        const n=render(results,false);
        symStatus.textContent=results.length+' of '+selected.length+' portals checked · '+n.toLocaleString()+' candidate specimens mapped so far.';
      }));
      if(version!==requestVersion)return;
    }
    if(version!==requestVersion)return;
    results.sort((a,b)=>portals.indexOf(a.portal)-portals.indexOf(b.portal));
    const count=render(results,true), failed=results.filter(r=>r.error).length, capped=results.filter(r=>r.capped).length;
    symStatus.textContent=count.toLocaleString()+' unique mappable candidate specimens from '+(selected.length-failed)+' of '+selected.length+' fully responding portals.'+
      (failed?' '+failed+' portal'+(failed===1?'':'s')+' incomplete or unavailable; see sources below.':'')+
      (capped?' '+capped+' portal'+(capped===1?'':'s')+' reached the 3,000-result search cap.':'')+
      (!count&&failed?' Try Refresh or open the linked portal searches.':'');
    reload.disabled=false;
  }
  bryoButton.addEventListener('click',()=>load('bryo'));
  allButton.addEventListener('click',()=>load('all'));
  reload.addEventListener('click',()=>load(scope,true));
  if(window.IntersectionObserver){
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();if(!started)load('bryo');}
    },{rootMargin:'180px'});
    observer.observe($('collections-sym-map'));
  }else load('bryo');
})();
