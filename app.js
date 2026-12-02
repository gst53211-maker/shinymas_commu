'use strict';
const $=id=>document.getElementById(id);
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const getLocal=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('sc-commu-'+key))??fallback;}catch{return fallback;}};
const saveLocal=(key,value)=>{try{localStorage.setItem('sc-commu-'+key,JSON.stringify(value));}catch{}};
const types={unit_event:'ユニットイベント',cross_event:'越境イベント',common:'共通コミュ',step:'共通コミュ',joint_common:'合同共通コミュ',halloween:'ハロウィン',collab:'コラボ',special:'特別コミュ',p_card:'Pカード',s_card:'Sカード'};
const isCross=e=>!e.member&&(e.crossColumn===true||['cross_event','halloween','special'].includes(e.type));
const isCommon=e=>['common','step','joint_common'].includes(e.type);
const isVerified=e=>['archived_announcement','official_announcement','official_release'].includes(e.verification);
let data,units,unitMap,selected,view,read=new Set(getLocal('read',[])),active=null,toastTimer;
// Explicit shared URLs take precedence over the last settings of this browser.
const prefsKey='prefs:'+location.pathname;
const incoming=new URLSearchParams(location.search);
const prefNames=['units','view','members','cardType','rarity','cardCategory','unitStories','cross','allCross','common','extra','year','readFilter','query'];
const storedPrefs=getLocal(prefsKey,'');
const params=prefNames.some(k=>incoming.has(k))?incoming:new URLSearchParams(typeof storedPrefs==='string'?storedPrefs:'');
const roster={"illumination": ["櫻木真乃", "風野灯織", "八宮めぐる"], "antica": ["月岡恋鐘", "田中摩美々", "白瀬咲耶", "三峰結華", "幽谷霧子"], "houkago": ["小宮果穂", "園田智代子", "西城樹里", "杜野凛世", "有栖川夏葉"], "alstroemeria": ["大崎甘奈", "大崎甜花", "桑山千雪"], "straylight": ["芹沢あさひ", "黛冬優子", "和泉愛依"], "noctchill": ["浅倉透", "樋口円香", "福丸小糸", "市川雛菜"], "shhis": ["七草にちか", "緋田美琴"], "cometik": ["斑鳩ルカ", "鈴木羽那", "郁田はるき"], "other": ["七草はづき", "天井努"]};
const memberUnit=new Map(Object.entries(roster).flatMap(([u,names])=>names.map(n=>[n,u])));
let picked=new Set(),cardRows=[];
const isCard=e=>e.type==='p_card'||e.type==='s_card';
const SOURCE='https://brilliant.avalon-studio.work/card/database.html';
// Display abbreviations only; retain the exact source value and existing read IDs.
const optionLabels=new Map([
 ['トワイライツコレクション','トワコレ'],
 ['My Songs Collection','マイコレ'],
 ['キャスティングコレクション','キャスコレ'],
 ['プレリュードコレクション','プレコレ'],
 ['パラレルコレクション','パラコレ'],
 ['誕生日限定','誕生日'],
 ['AXE8','AXE8'],
 ['REFRAC7IONS','リフラク']
]);
// Empty set means all; within a group selections are OR, across groups AND.
const cardFilterOptions={cardType:[['p_card','Pカード'],['s_card','Sカード']],rarity:['UR','SSR','SR','R','N'].map(v=>[v,v]),cardCategory:[...optionLabels]};
const cardFilters={};
function filterMatches(id,value){const set=cardFilters[id];return !set||set.size===0||set.has(value);}
function filterParam(id){const set=cardFilters[id];return set?.size?cardFilterOptions[id].filter(([v])=>set.has(v)).map(([v])=>v).join(','):'all';}
function initCardFilters(){for(const [id,options] of Object.entries(cardFilterOptions)){
 const values=new Set(options.map(([v])=>v));
 const set=new Set((params.get(id)||'').split(',').filter(v=>values.has(v)));cardFilters[id]=set;
 const root=$(id);root.replaceChildren();
 const buttons=new Map();
 const update=()=>{for(const [v,b] of buttons)b.setAttribute('aria-pressed',String(v==='all'?set.size===0:set.has(v)));};
 for(const [v,label] of [['all','すべて'],...options]){const b=el('button','card-filter-button',label);b.type='button';b.dataset.value=v;buttons.set(v,b);b.onclick=()=>{if(v==='all')set.clear();else if(set.has(v))set.delete(v);else set.add(v);update();render();};root.append(b);}
 update();
 }}
function optionTag(e){const label=optionLabels.get(e.option_attribute);if(!isCard(e)||!label)return null;const tag=el('span','option-tag',label);tag.title=e.option_attribute;return tag;}

function normalizeCards(raw){
 const arr=Array.isArray(raw)?raw:raw.cards;if(!Array.isArray(arr))throw Error('カードの配列がありません');
 const cardReadId=c=>typeof c.readKey==='string'&&c.readKey.startsWith('card:')?c.readKey:'card:'+JSON.stringify([c.idol,({'プロデュース':'p_card','サポート':'s_card',p_card:'p_card',s_card:'s_card'})[c.type],c.rarity,c.title]);
 const primaryIds=new Set(arr.map(cardReadId));let migrated=false;
 for(const c of arr){const id=cardReadId(c);for(const alias of Array.isArray(c.readAliases)?c.readAliases:[]){if(typeof alias==='string'&&alias!==id&&read.has(alias)&&!primaryIds.has(alias)){read.add(id);read.delete(alias);migrated=true;}}}
 if(migrated)saveLocal('read',[...read]);
 const result=new Map();for(const c of arr){const idol=c.idol,unit=memberUnit.get(idol),date=c.published||c.releaseDate,type=({'プロデュース':'p_card','サポート':'s_card',p_card:'p_card',s_card:'s_card'})[c.type];
 if(!unit||!type||typeof c.title!=='string'||!c.title.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!['UR','SSR','SR','R','N'].includes(c.rarity))continue;
 const id=typeof c.readKey==='string'&&c.readKey.startsWith('card:')?c.readKey:'card:'+JSON.stringify([idol,type,c.rarity,c.title]);const e={id,title:c.title,idol,units:[unit],releaseDate:date,type,rarity:c.rarity,option_attribute:typeof c.option_attribute==='string'?c.option_attribute.trim():'',verification:'pending',commu_count:Number.isInteger(c.commu_count)&&c.commu_count>=0?c.commu_count:null,commuStatus:c.commu_count===0?'no':Number.isInteger(c.commu_count)&&c.commu_count>0?'yes':['yes','no'].includes(c.commuStatus)?c.commuStatus:'unknown',evidenceUrl:typeof c.source==='string'?c.source:SOURCE,wikiUrl:typeof c.wikiUrl==='string'?c.wikiUrl:null,notes:'カード初回実装日を基準に表示。'};result.set(id,e);}
 return [...result.values()].filter(e=>e.commu_count!==0&&e.commuStatus!=='no');
}
// Split former shared common-story read keys once, without re-marking a later manual unread.
function migrateCommonRead(commus){
 const oldIds=new Set(commus.map(e=>e.legacyReadId).filter(id=>typeof id==='string'&&read.has(id)));
 if(!oldIds.size)return;
 for(const e of commus)if(oldIds.has(e.legacyReadId))read.add(e.id);
 for(const id of oldIds)read.delete(id);
 saveLocal('read',[...read]);
}
function visibleMembers(){return Object.values(roster).flat().filter(n=>picked.has(n)&&selected.has(memberUnit.get(n)));}
function renderMembers(){
 const root=$('members');root.replaceChildren();
 for(const u of units.filter(u=>selected.has(u.id))){
  const names=roster[u.id]||[], count=names.filter(n=>picked.has(n)).length;
  const all=names.length>0&&count===names.length;
  const group=el('div','member-group');group.style.setProperty('--unit',u.color);
  const label=el('button','member-label member-all',u.short);label.type='button';label.dataset.memberUnit=u.id;
  label.setAttribute('aria-pressed',all?'true':count?'mixed':'false');
  label.setAttribute('aria-label',`${u.short}：メンバー一括選択（${count}/${names.length}人）`);
  label.title=all?'メンバー全解除':'メンバー全選択';label.disabled=!names.length;
  label.onclick=()=>{for(const n of names){if(all)picked.delete(n);else picked.add(n);}render();$('members').querySelector(`[data-member-unit="${u.id}"]`)?.focus({preventScroll:true});};
  group.append(label);
  const wrap=el('div','member-buttons');
  for(const n of names){const b=el('button','member',n);b.type='button';b.setAttribute('aria-pressed',String(picked.has(n)));b.onclick=()=>{if(picked.has(n))picked.delete(n);else picked.add(n);render();};wrap.append(b);}
  group.append(wrap);root.append(group);
 }
 const has=visibleMembers().length>0;$('card-controls').hidden=!has;$('card-status').textContent=`カード ${cardRows.length}件`;
}
function updateYears(){const old=$('year').value;while($('year').options.length>1)$('year').remove(1);for(const y of [...new Set([...data.commus,...cardRows].map(e=>e.releaseDate.slice(0,4)))].sort()){const o=el('option','',y+'年');o.value=y;$('year').append(o);}$('year').value=[...$('year').options].some(o=>o.value===old)?old:'all';}

const mobile=matchMedia('(max-width:700px), (max-width:1000px) and (max-height:500px) and (orientation:landscape)');
$('advanced').open=!mobile.matches||['query','readFilter','allCross','common','extra'].some(k=>params.has(k)&&!['all','',k==='allCross'?'0':'1'].includes(params.get(k)));
function dateText(d){const t=el('time');t.dateTime=d;t.setAttribute('aria-label',d.replaceAll('-','/'));t.title=d.replaceAll('-','/');t.append(el('span','date-full',d.replaceAll('-','/')),el('span','date-short',d.slice(5).replace('-','/')));return t;}

const settings=['cross','allCross','common','extra'];
const norm=s=>String(s).normalize('NFKC').toLowerCase();
function urlState(){const p=new URLSearchParams();p.set('units',units.filter(u=>selected.has(u.id)).map(u=>u.id).join(','));p.set('view',view);p.set('members',visibleMembers().join(','));for(const id of ['cardType','rarity','cardCategory'])p.set(id,filterParam(id));for(const id of ['unitStories'])p.set(id,$(id).checked?'1':'0');for(const id of settings)p.set(id,$(id).checked?'1':'0');for(const id of ['year','readFilter','query'])if($(id).value&&$(id).value!=='all')p.set(id,$(id).value);return location.pathname+'?'+p.toString();}
function sync(){const url=urlState();saveLocal(prefsKey,url.slice(url.indexOf('?')+1));try{history.replaceState(null,'',url);}catch{}}
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2500);}
function theme(){const t=getLocal('theme','auto');if(t==='auto')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=t;$('theme').textContent='配色：'+({auto:'自動',light:'ライト',dark:'ダーク'}[t]||'自動');}
$('theme').addEventListener('click',()=>{const ts=['auto','light','dark'];saveLocal('theme',ts[(ts.indexOf(getLocal('theme','auto'))+1)%3]);theme();});theme();
function getRows(){const q=norm($('query').value).trim();return [...data.commus,...cardRows].filter(e=>{
 if(isCard(e)){if(!visibleMembers().includes(e.idol))return false;if(!filterMatches('cardType',e.type)||!filterMatches('rarity',e.rarity)||!filterMatches('cardCategory',e.option_attribute))return false;if(e.commuStatus==='no')return false;}else if(e.member&&!isCommon(e)){if(!visibleMembers().includes(e.member))return false;}else if(visibleMembers().length&&!$('unitStories').checked)return false;
 if($('year').value!=='all'&&!e.releaseDate.startsWith($('year').value))return false;
 if($('readFilter').value==='read'&&!read.has(e.id)||$('readFilter').value==='unread'&&read.has(e.id))return false;
 if(q&&!norm([e.title,e.idol||e.member||'',e.rarity||'',e.option_attribute||'',optionLabels.get(e.option_attribute)||'',types[e.type],e.type==='step'?'S.T.E.P. STEP':'',...e.units.flatMap(id=>[unitMap.get(id).name,unitMap.get(id).short])].join(' ')).includes(q))return false;
 if(isCommon(e)&&!$('common').checked)return false;
 if(['halloween','collab','special'].includes(e.type)&&!$('extra').checked)return false;
 const hit=e.units.some(id=>selected.has(id));
 if(isCross(e))return $('cross').checked&&(hit||$('allCross').checked||e.units.length===0);
 return hit;
 }).sort((a,b)=>a.releaseDate.localeCompare(b.releaseDate)||a.id.localeCompare(b.id));}
function tags(e){const n=el('span','tags');for(const id of e.units){const u=unitMap.get(id);const t=el('span','tag',u.short);t.style.setProperty('--unit',u.color);n.append(t);}return n;}
function setRead(e,checked){if(checked)read.add(e.id);else read.delete(e.id);saveLocal('read',[...read]);if(active&&active.id===e.id)$('read-toggle').textContent=checked?'未読に戻す':'既読にする';render();}
function readControl(e){const label=el('label','quick-read');const input=el('input');input.type='checkbox';input.checked=read.has(e.id);input.setAttribute('aria-label',e.title+(e.member?'（'+e.member+'）':'')+'の既読状態');input.addEventListener('change',()=>setRead(e,input.checked));label.append(input,el('span','',input.checked?'既読':'未読'));return label;}
function readWrap(e,button){const wrap=el('div','commu-entry'+(read.has(e.id)?' is-read':''));wrap.append(button,readControl(e));return wrap;}
function card(e,unit,withTags=false){const n=el('button','commu'+(isCommon(e)?' common':'')+(isCard(e)?' idol-card':''));n.type='button';n.dataset.id=e.id;if(unit)n.style.setProperty('--unit',unit.color);n.append(el('div','commu-title',e.title));const m=el('div','meta');m.append(el('span','type-label',isCard(e)?(e.type==='p_card'?'P':'S')+e.rarity+' · '+e.idol:types[e.type]+(e.member?' · '+e.member:'')));const opt=optionTag(e);if(opt)m.append(opt);n.append(m);if(withTags)n.append(tags(e));n.addEventListener('click',()=>detail(e));return readWrap(e,n);}
function renderTimeline(rows){const visible=units.filter(u=>selected.has(u.id)).flatMap(u=>[...(u.id==='other'||(visibleMembers().length&&!$('unitStories').checked)?[]:[u]),...visibleMembers().filter(n=>memberUnit.get(n)===u.id).map(n=>({...u,short:n,member:n}))]),cross=$('cross').checked&&!(visibleMembers().length&&!$('unitStories').checked),table=el('table','timeline-table');table.style.setProperty('--unit-count',visible.length);table.style.setProperty('--cross-count',cross?1:0);const cg=el('colgroup');const date=el('col');date.style.width='var(--date)';cg.append(date);visible.forEach(()=>cg.append(el('col')));if(cross)cg.append(el('col'));table.append(cg);const head=el('thead'),tr=el('tr'),th=el('th','date-col','実装日');th.scope='col';tr.append(th);for(const u of visible){const h=el('th','unit-head',u.short);h.scope='col';h.style.setProperty('--unit',u.color);tr.append(h);}if(cross){const h=el('th','cross-head','越境・特別');h.scope='col';tr.append(h);}head.append(tr);table.append(head);const body=el('tbody');let prev='';const byDate=new Map();for(const e of rows){if(!byDate.has(e.releaseDate))byDate.set(e.releaseDate,[]);byDate.get(e.releaseDate).push(e);}for(const [d,items] of byDate){const y=d.slice(0,4);if(y!==prev){const r=el('tr','year-row'),c=el('td','date-col',y+'年');r.append(c);const other=visible.length+(cross?1:0);if(other){const blank=el('td');blank.colSpan=other;r.append(blank);}body.append(r);prev=y;}const r=el('tr');const day=el('th','date-col');day.scope='row';day.append(dateText(d));r.append(day);for(const u of visible){const c=el('td');for(const e of items){if(!e.units.includes(u.id))continue;if(u.member){if((isCard(e)&&e.idol===u.member)||(!isCommon(e)&&e.member===u.member))c.append(card(e,u));continue;}if(isCard(e)||(e.member&&!isCommon(e)))continue;if(isCross(e))continue;c.append(card(e,u,e.type==='joint_common'));}r.append(c);}if(cross){const c=el('td');for(const e of items.filter(isCross))c.append(card(e,null,true));r.append(c);}body.append(r);}table.append(body);return table;}
function renderList(rows){const n=el('div','list');let prev='';for(const e of rows){const y=e.releaseDate.slice(0,4);if(y!==prev){n.append(el('div','list-year',y+'年'));prev=y;}const r=el('div','list-row'),t=dateText(e.releaseDate);r.append(t,card(e,isCross(e)?null:unitMap.get(e.units[0]),true));n.append(r);}return n;}
function render(){renderMembers();const rows=getRows();const sc=$('results'),top=sc.scrollTop,left=sc.scrollLeft;const activeFilters=Number(!!$('query').value.trim())+Number($('readFilter').value!=='all')+Number($('allCross').checked)+Number(!$('common').checked)+Number(!$('extra').checked);$('filter-status').textContent=activeFilters?`${activeFilters}件設定中`:'';for(const b of $('units').children)b.setAttribute('aria-pressed',String(selected.has(b.dataset.unit)));$('allCross').disabled=!$('cross').checked;$('timeline').setAttribute('aria-pressed',String(view==='timeline'));$('list').setAttribute('aria-pressed',String(view==='list'));$('hint').textContent=view==='timeline'?'横スワイプで列を移動。チェックで既読・未読を切替。':'コミュ名で詳細、チェックで既読・未読を切替。';$('count').textContent=`${rows.length} / ${data.commus.length+cardRows.length}件・${selected.size}ユニット${visibleMembers().length?`・${visibleMembers().length}人`:""}・既読 ${rows.filter(e=>read.has(e.id)).length}件`;$('results').replaceChildren(rows.length?(view==='timeline'?renderTimeline(rows):renderList(rows)):el('div','empty',visibleMembers().length?'該当するコミュ・カードがありません。表示条件を変更してください。':'該当するコミュがありません。表示条件を変更してください。'));sc.scrollTop=top;sc.scrollLeft=left;sync();}
function safeLink(label,url){if(!url)return null;try{const u=new URL(url);if(u.protocol!=='https:')return null;const a=el('a','',label);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a;}catch{return null;}}
// Wiki page names use 【card title】idol name, not the display-only brackets 〖〗.
// Preserve the original title and ID; only fix known page-name spelling differences.
const wikiTitleOverrides=new Map([
 ['樋口円香|Hug?','Hug？'],['浅倉透|(答え)','（答え）'],
 ['有栖川夏葉|さあ、正直に!','さあ、正直に！'],['小宮果穂|げっと!!!','げっと！！！']
]);
function cardWikiUrl(e){
 if(e.wikiUrl){try{const u=new URL(e.wikiUrl);if(u.protocol==='https:'&&u.hostname==='wikiwiki.jp'&&u.pathname.startsWith('/shinycolors/')&&decodeURIComponent(u.pathname).startsWith('/shinycolors/【'))return u.href;}catch{}}
 const title=wikiTitleOverrides.get(e.idol+'|'+e.title)||e.title.trim().replace(/^[【〖](.*)[】〗]$/u,'$1');
 return 'https://wikiwiki.jp/shinycolors/'+encodeURIComponent('【'+title+'】'+e.idol);
}
function appendDetailLink(body,label,url){const a=safeLink(label,url);if(a){const p=el('p');p.append(a);body.append(p);}}
function isWikiTimelineUrl(value){try{const u=new URL(value);return u.hostname==='wikiwiki.jp'&&decodeURIComponent(u.pathname).replace(/\/$/,'')==='/shinycolors/コミュ実装順';}catch{return false;}}
function detail(e){
 active=e;$('detail-date').textContent=e.releaseDate.replaceAll('-','/');$('detail-title').textContent=e.title;
 const b=$('detail-body');b.replaceChildren(el('p','',types[e.type]),tags(e));if(e.member)b.append(el('p','',e.member));
 if(isCard(e)){
  const meta=el('p','detail-card-meta',`${e.idol} ／ ${e.rarity}`);const opt=optionTag(e);if(opt)meta.append(opt);b.append(meta);
  appendDetailLink(b,'シャニマス攻略Wiki：カード詳細',cardWikiUrl(e));
 }else{
  if(e.announcementDate)b.append(el('p','',`開催予告日：${e.announcementDate}`));
  if(e.notes)b.append(el('p','muted',e.notes));
  if(!e.wikiUrl || !isWikiTimelineUrl(e.evidenceUrl))appendDetailLink(b,'参考資料',e.evidenceUrl);
 }
 appendDetailLink(b,'公式X 元投稿（外部リンク）',e.officialUrl);
 if(!isVerified(e)){
  const q=`from:imassc_official "${e.title.replace(/"/g,'')}"`;
  appendDetailLink(b,'公式Xの投稿を検索','https://x.com/search?q='+encodeURIComponent(q)+'&src=typed_query&f=live');
 }
 if(!isCard(e)){
  if(e.wikiUrl)appendDetailLink(b,'シャニマス攻略Wiki：イベント詳細',e.wikiUrl);
  else appendDetailLink(b,'参考：攻略Wikiのコミュ実装順','https://wikiwiki.jp/shinycolors/コミュ実装順');
 }
 $('read-toggle').textContent=read.has(e.id)?'未読に戻す':'既読にする';if(!$('detail').open)$('detail').showModal();
}
$('close').onclick=()=>$('detail').close();$('detail').addEventListener('click',e=>{if(e.target===$('detail')){const r=$('detail').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('detail').close();}});$('read-toggle').onclick=()=>{if(active)setRead(active,!read.has(active.id));};
async function init(){try{const response=await fetch('commu.json',{cache:'no-cache'});if(!response.ok)throw Error(`HTTP ${response.status}`);data=await response.json();migrateCommonRead(data.commus);units=data.units;unitMap=new Map(units.map(u=>[u.id,u]));selected=new Set((params.has('units')?params.get('units').split(','):(mobile.matches?['straylight','noctchill']:['illumination','straylight','noctchill'])).filter(id=>unitMap.has(id)));view=params.get('view')==='list'?'list':'timeline';for(const u of units){const b=el('button','unit',u.short);b.type='button';b.dataset.unit=u.id;b.style.setProperty('--unit',u.color);b.title=u.name;b.onclick=()=>{if(selected.has(u.id)){selected.delete(u.id);for(const n of roster[u.id]||[])picked.delete(n);}else selected.add(u.id);render();};$('units').append(b);}try{const r=await fetch('cards.json',{cache:'no-cache'});if(!r.ok)throw Error('HTTP '+r.status);const raw=await r.json();cardRows=normalizeCards(raw);}catch(e){console.warn('cards.json',e);cardRows=[];}
 picked=new Set((params.get('members')||'').split(',').filter(n=>memberUnit.has(n)&&selected.has(memberUnit.get(n))));
 initCardFilters();
 if(Object.values(cardFilters).some(set=>set.size))$('card-options').open=true;
 for(const id of ['unitStories']){if(params.has(id))$(id).checked=params.get(id)==='1';$(id).onchange=render;}
 updateYears();for(const id of settings){if(params.has(id))$(id).checked=params.get(id)==='1';$(id).onchange=render;}for(const id of ['year','readFilter','query']){if(params.has(id)){const v=params.get(id);if(id==='query'||Array.from($(id).options).some(o=>o.value===v))$(id).value=v;}$(id).addEventListener(id==='query'?'input':'change',render);}$('all').onclick=()=>{selected=new Set(units.map(u=>u.id));render();};$('none').onclick=()=>{selected.clear();picked.clear();render();};$('timeline').onclick=()=>{view='timeline';render();};$('list').onclick=()=>{view='list';render();};$('share').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);toast('表示条件付きURLをコピーしました');}catch{window.prompt('URLをコピーしてください',location.href);}};$('data-info').textContent=`データ更新：${data.updatedAt} ／ 収録 ${data.commus.length}件`;
render();}catch(e){$('count').textContent='読み込み失敗';$('results').replaceChildren(el('div','empty','commu.jsonを読み込めません。GitHub PagesまたはローカルHTTPサーバーで開いてください。'));console.error(e);}}
init();
