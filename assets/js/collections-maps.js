/* Collections maps: public iNaturalist tiles and public Symbiota occurrences.
 * No credentials, private coordinates, or server-side data persistence.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const inatStatus = $('collections-inat-status'), symStatus = $('collections-sym-status');
  if (!window.L) { inatStatus.textContent = symStatus.textContent = 'Interactive map unavailable. Please use the linked source portals.'; return; }

  // A native Leaflet control for both maps. Use browser fullscreen when
  // available; otherwise expand the map to the viewport (e.g. iOS Safari).
  function addFullscreenControl(map) {
    const container=map.getContainer();
    const ns='http://www.w3.org/2000/svg';
    let button, iconPath, placeholder=null, previousOverflow='', pending=false;
    const expanded=()=>document.fullscreenElement===container||placeholder!==null;
    const resize=()=>requestAnimationFrame(()=>map.invalidateSize({pan:false}));
    function update(){
      const on=expanded(), label=on?'Exit full screen':'Full screen';
      button.setAttribute('aria-pressed',String(on));
      button.setAttribute('aria-label',label);
      button.title=label;
      iconPath.setAttribute('d',on
        ?'M9 3v6H3 M15 3v6h6 M3 15h6v6 M21 15h-6v6'
        :'M9 3H3v6 M15 3h6v6 M3 15v6h6 M21 15v6h-6');
      resize();
    }
    function expandFallback(){
      // Move outside any transformed or clipped theme ancestor, restoring
      // the exact original DOM position when the visitor exits.
      placeholder=document.createElement('div');
      placeholder.style.height=container.getBoundingClientRect().height+'px';
      container.parentNode.insertBefore(placeholder,container);
      previousOverflow=document.body.style.overflow;
      document.body.style.overflow='hidden';
      document.body.appendChild(container);
      container.classList.add('collections-map-expanded');
      update();button.focus({preventScroll:true});
    }
    function collapseFallback(){
      if(!placeholder)return;
      placeholder.parentNode.insertBefore(container,placeholder);
      placeholder.remove();placeholder=null;
      container.classList.remove('collections-map-expanded');
      document.body.style.overflow=previousOverflow;
      update();button.focus({preventScroll:true});
    }
    const control=L.control({position:'topright'});
    control.onAdd=function(){
      const bar=L.DomUtil.create('div','leaflet-bar collections-fullscreen-control');
      button=L.DomUtil.create('button','collections-fullscreen-button',bar);
      button.type='button';
      const svg=document.createElementNS(ns,'svg');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
      svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
      svg.setAttribute('stroke-width','2');svg.setAttribute('stroke-linecap','round');
      svg.setAttribute('stroke-linejoin','round');
      iconPath=document.createElementNS(ns,'path');svg.append(iconPath);button.append(svg);
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      button.addEventListener('click',async()=>{
        if(pending)return;
        if(placeholder){collapseFallback();return;}
        pending=true;
        try{
          if(document.fullscreenElement===container){
            await document.exitFullscreen();
          }else if(document.fullscreenEnabled&&container.requestFullscreen){
            try{await container.requestFullscreen();}
            catch(err){expandFallback();}
          }else expandFallback();
        }finally{pending=false;update();}
      });
      update();
      return bar;
    };
    control.addTo(map);
    document.addEventListener('fullscreenchange',update);
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&placeholder){e.preventDefault();collapseFallback();}
    });
    window.addEventListener('resize',()=>{if(expanded())resize();});
  }

  function baseMap(id) {
    const map = L.map(id, { worldCopyJump: true, maxZoom: 19, scrollWheelZoom: true, preferCanvas: true }).setView([35,-90],3);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }).addTo(map);
    if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(map.getContainer());
    addFullscreenControl(map);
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
  let lookupVersion=0, lookupController=null, inatPopup=null;
  function cancelLookup(){
    lookupVersion++;
    if(lookupController)lookupController.abort();
    lookupController=null;
    if(inatPopup){imap.closePopup(inatPopup);inatPopup=null;}
  }
  function inatLayer(mode, filter) {
    const params = new URLSearchParams({user_id:'brandoncorder',verifiable:'any',...filter});
    const layer = L.tileLayer('https://api.inaturalist.org/v1/'+mode+'/{z}/{x}/{y}.png?'+params,{
      opacity:0.8,maxZoom:19,attribution:inatAttr,updateWhenIdle:true,keepBuffer:1
    }).on('tileerror',()=>{if(!tileError){tileError=true;inatStatus.textContent='Some observation tiles did not load. Try a different zoom or map style.';}});
    layers.push(layer); return layer;
  }
  function refreshInat() {
    cancelLookup();
    layers.splice(0).forEach(layer=>imap.removeLayer(layer));
    tileError=false;
    const mode=modeSelect.value;
    legend.hidden=mode==='all';
    if(mode==='all'){
      inatLayer('colored_heatmap',{}).addTo(imap);
      inatStatus.textContent='';
      return;
    }
    const endpoint=mode==='taxa'?'colored_heatmap':mode;
    taxa.forEach(t=>{
      if(active.has(t.name))inatLayer(endpoint,{...t.filter,color:t.color}).addTo(imap);
    });
    inatStatus.textContent=active.size?'':'Select at least one taxonomic group.';
  }
  taxa.forEach(t=>{
    const label=document.createElement('label'), input=document.createElement('input'), swatch=document.createElement('span'), caption=document.createElement('span');
    input.type='checkbox';input.checked=true;input.setAttribute('aria-label',t.name);
    swatch.className='collections-swatch';swatch.style.backgroundColor=t.color;swatch.setAttribute('aria-hidden','true');
    caption.textContent=t.name;label.append(input,swatch,caption);legend.append(label);
    input.addEventListener('change',()=>{if(input.checked)active.add(t.name);else active.delete(t.name);refreshInat();});
  });
  modeSelect.addEventListener('change',refreshInat);refreshInat();

  // Raster tile points have no individual DOM elements or record IDs.
  // On a click in points mode, look up public observations in a small box
  // around the clicked pixel and link to matching records. No full-data download.
  function observationGroup(r){
    const t=r.taxon||{};
    const ids=[String(t.id||''),...(Array.isArray(t.ancestor_ids)?t.ancestor_ids.map(String):[]),...String(t.ancestry||'').split('/')];
    if(ids.includes('47126')||t.iconic_taxon_name==='Plantae')return 'Plants';
    if(ids.includes('47170')||t.iconic_taxon_name==='Fungi')return 'Fungi';
    if(ids.includes('1')||['Animalia','Aves','Mammalia','Reptilia','Amphibia','Actinopterygii','Insecta','Arachnida','Mollusca'].includes(t.iconic_taxon_name))return 'Animals';
    return 'Other / unidentified';
  }
  function publicObservationPoint(r){
    if(r.geoprivacy==='private'||r.taxon_geoprivacy==='private')return null;
    const c=r.geojson&&r.geojson.coordinates;
    if(!Array.isArray(c)||c.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90)return null;
    return L.latLng(c[1],c[0]);
  }
  function recordLink(url,label){
    const a=document.createElement('a');a.className='record-link';a.href=url;a.textContent=label;a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  function observationPopup(latlng,content){
    if(!inatPopup)inatPopup=L.popup({maxWidth:330,maxHeight:320}).setLatLng(latlng);
    inatPopup.setContent(content).openOn(imap);
  }
  imap.on('popupclose',e=>{
    if(e.popup===inatPopup){lookupVersion++;if(lookupController)lookupController.abort();lookupController=null;inatPopup=null;}
  });
  imap.on('click',async e=>{
    if(modeSelect.value!=='points'||!active.size)return;
    cancelLookup();
    const version=++lookupVersion, box=document.createElement('div');
    if(imap.getZoom()<8){
      box.textContent='Zoom in further, then click near an observation point.';
      observationPopup(e.latlng,box);return;
    }
    const pixel=imap.latLngToContainerPoint(e.latlng), radius=16;
    const sw=imap.containerPointToLatLng(pixel.subtract([radius,radius])).wrap();
    const ne=imap.containerPointToLatLng(pixel.add([radius,radius])).wrap();
    // Leaflet container Y grows downwards: use min/max latitude.
    const south=Math.max(-90,Math.min(sw.lat,ne.lat)), north=Math.min(90,Math.max(sw.lat,ne.lat));
    const west=sw.lng,east=ne.lng;
    const bounds=west<=east?[[west,east]]:[[west,180],[-180,east]];
    const activeNames=new Set(active);
    const baseParams={user_id:'brandoncorder',verifiable:'any',geo:'true',per_page:'200',swlat:String(south),nelat:String(north)};
    // Apply the same taxonomic restriction server-side when expressible.
    const included=taxa.filter(t=>activeNames.has(t.name)&&t.filter.taxon_id).map(t=>t.filter.taxon_id);
    if(!activeNames.has('Other / unidentified'))baseParams.taxon_id=included.join(',');
    else if(included.length===0)baseParams.without_taxon_id='47126,47170,1';
    else if(included.length<3)baseParams.without_taxon_id=taxa.filter(t=>t.filter.taxon_id&&!activeNames.has(t.name)).map(t=>t.filter.taxon_id).join(',');
    box.textContent='Finding nearby public observations…';observationPopup(e.latlng,box);
    const controller=new AbortController();lookupController=controller;
    const timer=setTimeout(()=>controller.abort(),15000);
    const resultBox=document.createElement('div');
    try{
      const rows=new Map();let truncated=false;
      for(let i=0;i<bounds.length;i++){
        if(i)await new Promise(resolve=>setTimeout(resolve,1100));
        if(version!==lookupVersion)return;
        const p=new URLSearchParams({...baseParams,swlng:String(bounds[i][0]),nelng:String(bounds[i][1])});
        const response=await fetch('https://api.inaturalist.org/v1/observations?'+p,{credentials:'omit',signal:controller.signal});
        if(!response.ok)throw Error('HTTP '+response.status);
        const data=await response.json();
        if(!Array.isArray(data.results))throw Error('Unexpected API response');
        if(Number(data.total_results)>data.results.length)truncated=true;
        data.results.forEach(r=>{if(/^\d+$/.test(String(r.id)))rows.set(String(r.id),r);});
      }
      if(version!==lookupVersion)return;
      const matches=[];
      rows.forEach(r=>{
        const loc=publicObservationPoint(r);
        if(!loc||!activeNames.has(observationGroup(r)))return;
        // Use the nearest wrapped world copy of the public point.
        const lng=loc.lng+360*Math.round((e.latlng.lng-loc.lng)/360);
        const distance=pixel.distanceTo(imap.latLngToContainerPoint([loc.lat,lng]));
        if(distance<=radius)matches.push({r,distance});
      });
      matches.sort((a,b)=>a.distance-b.distance);
      const heading=document.createElement('div');heading.className='record-heading';
      heading.textContent=matches.length?(matches.length===1?'Nearby observation':matches.length+' nearby observations'):'No matching public point found. Try zooming in or clicking closer to a point.';
      resultBox.append(heading);
      matches.slice(0,12).forEach(({r})=>{
        const item=document.createElement('div');item.className='record-block';
        const a=recordLink('https://www.inaturalist.org/observations/'+r.id,(r.taxon&&r.taxon.name)||r.species_guess||'Unidentified observation');
        item.append(a);
        if(r.observed_on){const date=document.createElement('div');date.textContent=r.observed_on;item.append(date);}
        resultBox.append(item);
      });
      if(truncated||matches.length>12){const note=document.createElement('div');note.textContent='Results limited; zoom in to narrow the search.';resultBox.append(note);}
    }catch(err){
      if(version!==lookupVersion)return;
      resultBox.textContent='Could not retrieve nearby observations. Try again.';
    }finally{
      clearTimeout(timer);
      if(lookupController===controller)lookupController=null;
    }
    if(version===lookupVersion&&inatPopup)inatPopup.setContent(resultBox);
  });


  // Symbiota is federated. Independently toggle the three selected portals.
  // The source status makes gaps explicit.
  const portals=[
    {id:'bryo',name:'Bryophyte Portal',base:'https://bryophyteportal.org/portal',color:'#487e46'},
    {id:'seinet',name:'SEINet',base:'https://swbiodiversity.org/seinet',color:'#2674a6'},
    {id:'lichen',name:'Lichen Portal',base:'https://lichenportal.org/cnalh',color:'#b28a26'}
  ];
  const smap=baseMap('collections-sym-map'), markers=L.featureGroup().addTo(smap);
  const sources=$('collections-sym-sources'), reload=$('collections-sym-reload');
  const portalChecks=new Map(portals.map(p=>[p.id,$('collections-sym-'+p.id)]));
  const selectedIds=new Set(['bryo']);
  const cache=new Map(), inFlight=new Map(), displayed=new Map();
  let requestVersion=0, started=false;
  const text=v=>String(v==null?'':v).trim();
  const normal=v=>text(v).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const aliases=['Brandon Corder','Brandon D. Corder','Brandon David Corder','Corder, Brandon','Corder, Brandon D.','B. D. Corder','B. Corder','Corder, B. D.','Corder, B.'].map(normal);
  const plausible=v=>aliases.some(n=>(' '+normal(v)+' ').includes(' '+n+' '));
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  // Only explicitly preserved specimens. Reject observation records even
  // when a portal has imported or misclassified an iNaturalist occurrence.
  function isPhysicalSpecimen(r){
    const basis=String(r.basisOfRecord??r.basisofrecord??r.basis_of_record??'').toLowerCase().replace(/[^a-z]/g,'');
    if(!['preservedspecimen','specimen','physicalspecimen'].includes(basis))return false;
    const provenance=[r.occurrenceID,r.occurrenceid,r.recordID,r.recordid,r.references,r.reference,
      r.institutionCode,r.institutioncode,r.collectionCode,r.collectioncode,r.datasetName,r.datasetname,
      r.catalogNumber,r.catalognumber,r.source,r.publisher,r.ownerInstitutionCode,r.identifiedBy,
      r.identifier,r.identifiers,r.verbatimBasisOfRecord,r.verbatimbasisofrecord];
    return !/inaturalist|(?:^|[^a-z])inat(?:[^a-z]|$)/i.test(JSON.stringify(provenance));
  }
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
            if(!plausible(r.recordedBy||r.recordedby)||!isPhysicalSpecimen(r))continue;
            const key=recordKey(r,p), location=coords(r);
            if(!key||!location||!/^\d+$/.test(text(r.occid||r.occurrencePK)))continue;
            // Retain only fields needed for the map, never raw exact locations.
            rows.set(key,{key,location,portal:p,id:text(r.occid||r.occurrencePK),name:text(r.scientificName||r.sciname||r.scientificname)||'Unidentified specimen',
              collector:text(r.recordedBy||r.recordedby),number:text(r.recordNumber||r.recordnumber),
              institution:text(r.institutionCode||r.institutioncode),catalog:text(r.catalogNumber||r.catalognumber),date:text(r.eventDate||r.eventdate||r.verbatimEventDate||r.verbatimeventdate),
              family:text(r.family),county:text(r.county),state:text(r.stateProvince||r.stateprovince),country:text(r.country),
              identifiedBy:text(r.identifiedBy||r.identifiedby)});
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
  function specimenDetails(records){
    const box=document.createElement('div');
    if(records.length>1){
      const heading=document.createElement('div');heading.className='record-heading';
      heading.textContent=records.length+' specimens at this approximate location';box.append(heading);
    }
    records.forEach(r=>{
      const item=document.createElement('div');item.className='record-block';
      const title=document.createElement('strong');title.className='record-title specimen-name';title.textContent=r.name;item.append(title);
      [['Family',r.family],['Date collected',r.date],['Collector',r.collector],['Collector number',r.number],
       ['County',r.county],['State / province',r.state],['Country',r.country],['Herbarium',r.institution],
       ['Catalog number',r.catalog],['Identified by',r.identifiedBy],['Portal',r.portal.name]].forEach(([label,value])=>{
        if(!value)return;
        const line=document.createElement('div'), name=document.createElement('span');
        name.className='record-label';name.textContent=label+': ';line.append(name,document.createTextNode(value));item.append(line);
      });
      item.append(recordLink(r.portal.base+'/collections/individual/index.php?occid='+r.id,'View specimen record'));
      box.append(item);
    });
    return box;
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
    // Generalized coordinates can put several specimens on one point.
    // Group coincident records so none are hidden underneath another marker.
    const byLocation=new Map();
    unique.forEach(r=>{
      const key=r.location.join(',');
      if(!byLocation.has(key))byLocation.set(key,[]);
      byLocation.get(key).push(r);
    });
    byLocation.forEach(records=>{
      const first=records[0], mixed=records.some(r=>r.portal.id!==first.portal.id);
      const color=mixed?'#555b56':first.portal.color;
      const tooltip=document.createElement('span');tooltip.className='specimen-name';
      tooltip.textContent=records.length===1?first.name:records.length+' specimens';
      L.circleMarker(first.location,{radius:records.length>1?7:5,color,weight:1,fillColor:color,fillOpacity:.8})
        .bindTooltip(tooltip).bindPopup(()=>specimenDetails(records),{maxWidth:340,maxHeight:360}).addTo(markers);
    });
    if(fit&&unique.size)smap.fitBounds(markers.getBounds(),{padding:[24,24],maxZoom:7});
    return unique.size;
  }
  async function load(force=false){
    started=true;const version=++requestVersion;
    portalChecks.forEach((checkbox,id)=>{checkbox.checked=selectedIds.has(id);});
    const selected=portals.filter(p=>selectedIds.has(p.id));
    if(!selected.length){markers.clearLayers();sources.replaceChildren();reload.disabled=false;symStatus.textContent='Select a portal to display specimens.';return;}
    // Keep already retrieved selected portals visible while adding others.
    const visible=()=>selected.map(p=>displayed.get(p.id)).filter(Boolean);
    render(visible(),false);reload.disabled=true;
    symStatus.textContent='Loading '+selected.length+' selected Symbiota portal'+(selected.length===1?'':'s')+'…';
    const results=[];
    // Two portals at a time, so a single slow portal does not block all others.
    for(let i=0;i<selected.length;i+=2){
      const batch=selected.slice(i,i+2);
      await Promise.all(batch.map(async p=>{
        const result=await getPortal(p,force);
        if(version!==requestVersion)return;
        results.push(result);displayed.set(p.id,result);
        const n=render(visible(),false);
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
  portalChecks.forEach((checkbox,id)=>checkbox.addEventListener('change',()=>{
    if(checkbox.checked)selectedIds.add(id);else selectedIds.delete(id);
    load();
  }));
  reload.addEventListener('click',()=>load(true));
  if(window.IntersectionObserver){
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();if(!started)load();}
    },{rootMargin:'180px'});
    observer.observe($('collections-sym-map'));
  }else load();
})();
