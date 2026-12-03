/* Experimental public occurrence maps. Never request authenticated locality data.
 * The GBIF and Symbiota layers are separate, with deduplication within each source.
 * Direct portal API availability and collector identity must be verified by the user.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const names = ['Brandon Corder','Brandon D. Corder','Brandon David Corder','Corder, Brandon','Corder, Brandon D.','B. D. Corder','B. Corder','Corder, B. D.','Corder, B.'];
  const orcid = 'https://orcid.org/0000-0002-6442-2355';
  const gbifEndpoint = 'https://api.gbif.org/v1/occurrence/search';
  const symBase = 'https://bryophyteportal.org/portal';
  const maps = {}, groups = {};
  let voucherLayer;
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const normal = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normalizedNames = names.map(normal);
  function plausible(name) {
    const s = normal(name);
    return normalizedNames.some(n => (' '+s+' ').includes(' '+n+' '));
  }
  function getMap(id) {
    if (maps[id]) { maps[id].invalidateSize(); return maps[id]; }
    if (!window.L) { $(id+'-status').textContent = 'Leaflet failed to load.'; return null; }
    const m = L.map(id+'-map', {maxZoom:19,worldCopyJump:true,scrollWheelZoom:false}).setView([35,-90],3);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }).addTo(m);
    maps[id] = m;
    groups[id] = L.featureGroup().addTo(m);
    return m;
  }
  function voucher() {
    const m = getMap('voucher'); if (!m) return;
    if (voucherLayer) m.removeLayer(voucherLayer);
    const filter = 'user_id=brandoncorder&verifiable=any&field:Collector%20Number=';
    const mode = $('voucher-mode').value;
    $('voucher-status').textContent = 'Live iNaturalist tiles filtered by Collector Number; compare with the source search to verify coverage.';
    voucherLayer = L.tileLayer('https://api.inaturalist.org/v1/'+mode+'/{z}/{x}/{y}.png?'+filter,{
      opacity:0.8,maxZoom:19,attribution:'<a href="https://www.inaturalist.org/">iNaturalist contributors</a>'
    }).on('tileerror',()=>{$('voucher-status').textContent='Some iNaturalist tiles failed to load. Use the source search link to check results.';}).addTo(m);
  }
  document.querySelectorAll('[data-specimen]').forEach(button => button.addEventListener('click', () => {
    const id=button.dataset.specimen;
    document.querySelectorAll('[data-specimen]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    ['gbif','voucher','sym'].forEach(n=>{$('exp-'+n).hidden=n!==id;});
    if(id==='voucher')voucher(); else getMap(id);
  }));
  $('voucher-mode').addEventListener('change',voucher);
  function text(v){return String(v == null ? '' : v).trim();}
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
  function coordinates(r) {
    if (text(r.informationWithheld) || text(r.informationwithheld) ||
        (text(r.recordSecurity || r.recordsecurity) && text(r.recordSecurity || r.recordsecurity) !== '0') ||
        r.coordinateUncertaintyInMeters === 'withheld') return null;
    const lat = r.decimalLatitude ?? r.decimallatitude ?? r.latitude;
    const lon = r.decimalLongitude ?? r.decimallongitude ?? r.longitude;
    if (!text(lat) || !text(lon)) return null;
    const a=Number(lat), b=Number(lon);
    if (!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180||(a===0&&b===0))return null;
    // Deliberately generalize even public specimen coordinates on this prototype.
    return [Math.round(a*10)/10,Math.round(b*10)/10];
  }
  function plot(id, records) {
    const m=getMap(id); if(!m)return 0;
    const g=groups[id];g.clearLayers();let count=0;
    for(const r of records) {
      const loc=coordinates(r); if(!loc)continue;
      const box=document.createElement('div');
      const title=document.createElement('strong');
      title.style.color='#000';title.textContent=text(r.scientificName||r.scientificname||r.sciname||r.species)||'Unidentified specimen';box.append(title);
      for(const value of [r.recordedBy||r.recordedby,r.recordNumber||r.recordnumber,r.institutionCode||r.institutioncode,r.catalogNumber||r.catalognumber,r.eventDate||r.eventdate]){
        if(text(value)){const line=document.createElement('div');line.textContent=text(value);box.append(line);}
      }
      const key=id==='gbif'?r.key:(r.occid||r.occurrencePK);
      if(/^\d+$/.test(text(key))){
        const a=document.createElement('a');
        a.href=id==='gbif'?'https://www.gbif.org/occurrence/'+key:symBase+'/collections/individual/index.php?occid='+key;
        a.textContent='Open source record';a.target='_blank';a.rel='noopener';box.append(a);
      }
      L.circleMarker(loc,{radius:5,color:'#315d48',weight:1,fillColor:'#3b7955',fillOpacity:.8}).bindPopup(box).addTo(g);count++;
    }
    if(count)m.fitBounds(g.getBounds(),{padding:[24,24],maxZoom:7});
    return count;
  }
  async function json(url) {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try{
      const r=await fetch(url,{signal:controller.signal,credentials:'omit'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      return await r.json();
    } finally {clearTimeout(timer);}
  }
  async function loadGbif() {
    const btn=$('gbif-load'),out=$('gbif-status');btn.disabled=true;
    const rows=new Map(),errors=[];let capped=0,skipped=0;
    try {
      const queries=[...names.map(n=>['recordedBy',n]),['recordedByID',orcid]];
      for(let i=0;i<queries.length;i++){
        const [field,value]=queries[i];
        out.textContent='Query '+(i+1)+' of '+queries.length+': '+value+' · '+rows.size+' unique candidates';
        try {
          // Bounded per-alias pagination avoids overwhelming this test page.
          for(let offset=0;offset<3000;offset+=300){
            const p=new URLSearchParams({[field]:value,basisOfRecord:'PRESERVED_SPECIMEN',hasCoordinate:'true',hasGeospatialIssue:'false',limit:'300',offset:String(offset)});
            const d=await json(gbifEndpoint+'?'+p);
            if(!Array.isArray(d.results))throw Error('Unexpected API response');
            for(const r of d.results){
              if(!r.key||!isPhysicalSpecimen(r))continue;
              if(field!=='recordedByID'&&!plausible(r.recordedBy)){skipped++;continue;}
              rows.set(String(r.key),r);
            }
            if(d.endOfRecords||d.results.length<300)break;
            if(offset===2700)capped++;
            await delay(300);
          }
        }catch(e){errors.push(value+': '+e.message);}
        await delay(300);
      }
      const n=plot('gbif',rows.values());
      out.textContent=n.toLocaleString()+' mapped of '+rows.size.toLocaleString()+' unique candidate GBIF records; '+skipped+' nonmatching-name responses skipped. '+(capped?capped+' searches reached the test cap (3,000 each). ':'')+(errors.length?'Partial results; '+errors.length+' queries failed: '+errors.join('; '):'All alias queries completed. Identity and duplicates across institutions still require review.');
    }finally{btn.disabled=false;}
  }
  async function loadSym() {
    const btn=$('sym-load'),out=$('sym-status');btn.disabled=true;
    const rows=new Map();let scanned=0,more=false;
    try {
      // The upstream Symbiota OccurrenceController documents recordedBy, limit, offset.
      // Its name query is full-text, so returned collectors require local verification.
      for(let offset=0;offset<3000;offset+=300){
        out.textContent='Querying public Bryophyte Portal · '+scanned+' results examined';
        const p=new URLSearchParams({recordedBy:'Brandon Corder',limit:'300',offset:String(offset)});
        const d=await json(symBase+'/api/v2/occurrence?'+p);
        if(!Array.isArray(d.results))throw Error('Unexpected Symbiota response');
        scanned+=d.results.length;
        for(const r of d.results){
          if(!plausible(r.recordedBy||r.recordedby)||!isPhysicalSpecimen(r))continue;
          const k=r.occid||r.occurrenceID||r.recordID;
          if(k)rows.set(String(k),r);
        }
        if(d.endOfRecords||d.results.length<300||(Number(d.count)>0&&scanned>=Number(d.count)))break;
        if(offset===2700)more=true;
        await delay(400);
      }
      const n=plot('sym',rows.values());
      out.textContent=n+' mapped of '+rows.size+' unique name-matching candidates ('+scanned+' API records examined). '+(more?'Reached 3,000-record test cap. ':'')+'Review collector aliases and compare with portal search.';
    }catch(e){
      const n=plot('sym',rows.values());
      out.textContent='Direct portal request failed: '+e.message+'. '+(n?n+' partial records mapped. ':'')+'The portal may require human verification or disallow cross-origin requests. Search the portal and import a public CSV below.';
    }finally{btn.disabled=false;}
  }
  $('gbif-load').addEventListener('click',loadGbif);
  $('sym-load').addEventListener('click',loadSym);
  $('sym-csv').addEventListener('change',function(){
    const file=this.files[0],out=$('sym-status');if(!file)return;
    if(!window.Papa){out.textContent='CSV parser could not load.';return;}
    if(file.size>25000000){out.textContent='Choose a collector-specific export smaller than 25 MB.';return;}
    // Public, redacted export only. No upload or persistence.
    Papa.parse(file,{header:true,skipEmptyLines:'greedy',transformHeader:h=>h.trim().replace(/^dwc:/i,'').toLowerCase(),complete:result=>{
      if(result.errors.length){out.textContent='CSV parse error: '+result.errors[0].message;return;}
      const fields=result.meta.fields||[];
      if(!fields.some(f=>['decimallatitude','latitude'].includes(f))||!fields.some(f=>['decimallongitude','longitude'].includes(f))){out.textContent='No latitude/longitude columns found.';return;}
      const hasCollector=fields.includes('recordedby');
      const rows=result.data.filter(r=>isPhysicalSpecimen(r)&&(!hasCollector||plausible(r.recordedby)));
      const n=plot('sym',rows);
      out.textContent=n+' mapped of '+rows.length+' '+(hasCollector?'collector-matching':'imported (no collector column)')+' rows. File processed locally; no data uploaded.';
    },error:e=>{out.textContent='Could not read file: '+e.message;}});
  });
  getMap('gbif');
})();
