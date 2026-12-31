import { fetchAPI, fetchAPIAsset, fetchAPIPage } from '../js/auth.js';
import { renderPagination, setPaginationBusy } from '../js/pagination.js';
import { DEFAULT_MEDIA_CROP, cropRenderStyle, cropStyle, dragMediaCrop, normalizeMediaCrop } from './crop.js';
import { searchAssets } from './asset-catalog.js';

const requests = { fetchAPI, fetchAPIAsset, fetchAPIPage };
export function mount(page) {
const { fetchAPI, fetchAPIAsset, fetchAPIPage } = page.bindAPI(requests);
const setTimeout = page.timeout;
const $ = id => document.getElementById(id);
const templates = {
  comunicado:{label:'Comunicado / Regra Interna',badge:'Regras',group:'Cards internos',defaultIcon:'triangle-alert',layout:'alert',media:false,fields:[['titulo','Título',40,'Ex: Uso consciente de EPI'],['subtitulo','Categoria / vigência',60,'Ex: Válido a partir de 01/08'],['regraPrincipal','Regra principal',80,'Ex: A regra em destaque'],['corpo','Corpo do texto',220,'Descreva o comunicado...']]},
  beneficio:{label:'Benefício',badge:'Benefícios',group:'Cards internos',defaultIcon:'gift',layout:'media',media:true,fields:[['titulo','Nome do benefício',40,'Ex: Novo benefício'],['subtitulo','Condição / valor',40,'Ex: A partir de R$ 39,90'],['corpo','Descrição',150,'Explique como usar...']]},
  evento:{label:'Evento / Treinamento',badge:'Eventos',group:'Cards internos',defaultIcon:'calendar-days',layout:'event',media:true,fields:[['titulo','Título do evento',40,'Ex: Treinamento de liderança'],['subtitulo','Local',40,'Ex: Ownerinc Academy'],['corpo','Descrição',120,'Objetivo do evento...'],['data','Data e hora',20,'Ex: 11/03, 14h-17h']]},
  aniversariante:{label:'Aniversariante',badge:'Aniversários',group:'Cards internos',defaultIcon:'cake',layout:'birthday',media:true,fields:[['titulo','Nome do colaborador',30,'Ex: Amanda'],['data','Data de aniversário',5,'Ex: 26/11']]},
  novo_funcionario:{label:'Novo funcionário',badge:'Boas-vindas',group:'Cards internos',defaultIcon:'user',layout:'employee',media:true,fields:[['titulo','Nome do colaborador',35,'Ex: Amanda Silva'],['subtitulo','Cargo / unidade',50,'Ex: Analista de operações · Gramado'],['data','Data de início',5,'Ex: 01/09'],['corpo','Mensagem de boas-vindas',160,'Apresente a nova pessoa ao time...']]},
  data_comemorativa:{label:'Data Comemorativa',badge:'Campanhas',group:'Cards internos',defaultIcon:'sparkles',layout:'default',media:true,fields:[['titulo','Título',40,'Ex: Páscoa solidária'],['corpo','Mensagem',180,'Mensagem da campanha...']]},
  vaga:{label:'Vaga / Recrutamento',badge:'Vagas',group:'Cards internos',defaultIcon:'briefcase-business',layout:'vacancy',media:false,fields:[['titulo','Cargo',40,'Ex: Analista de operações'],['subtitulo','Unidade / área',40,'Ex: Gramado · Operações'],['descricao','Descritivo da vaga',220,'Apresente a missão e o dia a dia da posição...'],['requisitos','Requisitos (um por linha)',160,'Experiência\nDisponibilidade\nEnsino médio'],['beneficios','Benefícios (um por linha)',140,'Plano de saúde\nVale-alimentação'],['prazo','Prazo para candidatura',5,'Ex: 30/08'],['contato','Canal de candidatura',50,'Ex: vagas@ownerinc.com']]},
  parceria:{label:'Parceria / Fornecedor',badge:'Externo',group:'Cards externos',defaultIcon:'handshake',layout:'default',media:true,fields:[['titulo','Nome do parceiro',40,'Ex: Nome da empresa'],['subtitulo','Local',30,'Ex: Gramado'],['corpo','Observação',60,'Observação curta...'],['data','Telefone',20,'Ex: (54) 0000-0000']]},
  institucional:{label:'Institucional / Diversos',badge:'Diversos',group:'Cards internos',defaultIcon:'info',layout:'default',media:true,fields:[['titulo','Título',40,'Ex: Nossa cultura'],['corpo','Corpo do texto',200,'Conteúdo livre...']]},
};
const activeTemplateKeys=['comunicado','vaga','aniversariante','novo_funcionario'];
// These reserved keys travel with the existing values JSON (including duplication).
// Missing format is always square; only a fresh selection gets the portrait marker.
const fieldTargets = {
  titulo: 'h2', subtitulo: '.sub', regraPrincipal: '.highlight', corpo: '.body',
  data: '.birthday .birthday-date,.birthday .card-kicker span,.employee-start strong,.date-box,.card-footer span',
  descricao: '.vacancy-description p', prazo: '.vacancy-apply span:first-of-type',
  contato: '.vacancy-apply span:last-of-type',
  requisitos: '.vacancy-sections > div:first-child .requirements span',
  beneficios: '.vacancy-sections > div:last-child .requirements span',
};
function fontScale(id) {
  const n = current.values._fontScale?.[id];
  return Number.isInteger(n) && n >= 60 && n <= 160 ? n : 100;
}
function cardHeight() { return current.values._format === 'portrait' ? 1350 : 1080; }
function prepareLayout(card) {
  if (!card) {
    current.values._format = 'portrait';
    if (current.template === 'aniversariante') current.values._birthdayLayout = 'centered-v1';
  }
  $('cardCanvas').style.setProperty('aspect-ratio', `1080 / ${cardHeight()}`);
  $('cardDimensions').textContent = `1080 × ${cardHeight()} px`;
}
function fontControl(id,label) {
  return `<div class="font-control"><label for="font-${id}">Fonte</label><input type="range" aria-label="Tamanho da fonte: ${esc(label)}" id="font-${id}" min="60" max="160" step="5" value="${fontScale(id)}"><output for="font-${id}" id="font-value-${id}">${fontScale(id)}%</output></div>`;
}
function mountFontControls() {
  for (const [id] of templates[current.template].fields) {
    const slider = $(`font-${id}`);
    slider.oninput = () => {
      const scale = Number(slider.value);
      if (scale === fontScale(id) || !Number.isInteger(scale) || scale < 60 || scale > 160) return;
      const sizes = Object.fromEntries(templates[current.template].fields
        .map(([key]) => [key, key === id ? scale : fontScale(key)]).filter(([,n]) => n !== 100));
      if (Object.keys(sizes).length) current.values._fontScale = sizes;
      else delete current.values._fontScale;
      editRevision++;
      $(`font-value-${id}`).textContent = `${scale}%`;
      syncOverflow();
    };
  }
}
function applyFontScales(canvas) {
  for (const [id] of templates[current.template]?.fields || []) {
    const scale = fontScale(id);
    const selector = id === 'data' && current.template === 'aniversariante' ? '.birthday .birthday-date,.birthday .card-kicker span'
      : id === 'data' && current.template === 'novo_funcionario' ? '.employee-start strong' : fieldTargets[id];
    for (const el of canvas.querySelectorAll(selector)) {
      // Start with the responsive template size, never a previously scaled value.
      if (el.style.fontSize) el.style.removeProperty('font-size');
      if (scale !== 100) el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * scale / 100}px`;
    }
  }
}
let current={template:null,values:{},icon:null,illustration:null,mode:'light',mediaSize:'medium',mediaId:null,mediaUrl: null,mediaCrop:{...DEFAULT_MEDIA_CROP},mediaStatus:'idle',editingId:null,fromHistory:false};
let assetMode='icon';
let mediaVersion=0;
let cropDraft=null;
let cropDrag=null;
let cropOpener=null;
let cropResizeObserver=null;
let cropResizeTargets=new Set();
let documentGeneration = 0;
let editRevision = 0;
let exportInProgress = false;
let savedSnapshot = null;
let pendingMediaOperation = null;
let pendingMediaLoad = null;
let pendingSaveCount = 0;
let savedOffset = 0;
let savedRequestToken = 0;
let historyCardLoadToken = 0;
let savedQueryKey = null;
let savedTotal = 0;
const SAVED_PAGE_SIZE = 20;
let navigationConfirmed = false;
const NAVIGATION_MESSAGE='Há alterações do AutoCard que ainda não foram salvas. Sair mesmo assim?';
const MEDIA_STATUS_MESSAGES={idle:'Nenhuma imagem selecionada.',uploading:'Enviando imagem…',loading:'Carregando imagem…',ready:'Imagem pronta para uso.',error:'Não foi possível carregar a imagem.'};
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function icon(name,size=20){return `<i data-lucide="${name}" style="width:${size}px;height:${size}px"></i>`}
function activateIcons(){window.lucide?.createIcons?.()}
function toast(message){if(!page.active)return;$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('show'),2500)}
function revokeMediaUrl(url){if(typeof url==='string'&&url.startsWith('blob:'))URL.revokeObjectURL(url)}
function setMediaStatus(status,message=MEDIA_STATUS_MESSAGES[status]){current.mediaStatus=status;const element=$('mediaStatus');if(!element)return;element.textContent=message||'';element.setAttribute('aria-live','polite');element.setAttribute('data-state',status)}
function variantForMode(mode){return mode==='dark'?'noir':mode==='beige'?'beige':'editorial'}
function editorPayload(){const values=Object.keys(current.values||{}).sort().reduce((result,key)=>{result[key]=current.values[key];return result},{});return {template:current.template,values,icon:current.icon,illustration:current.illustration,mode:current.mode,variant:variantForMode(current.mode),mediaSize:current.mediaSize,mediaId:current.mediaId,mediaCrop:normalizeMediaCrop(current.mediaCrop)}}
function mediaSnapshot(){return {mediaId:current.mediaId,mediaUrl:current.mediaUrl,mediaCrop:{...current.mediaCrop},mediaStatus:current.mediaStatus,pendingLoad:pendingMediaLoad}}
function snapshotPayload(){return JSON.stringify(editorPayload())}
function isDirty(){if(cropDraft&&JSON.stringify(cropDraft)!==JSON.stringify(current.mediaCrop))return true;if(!current.template)return Boolean(pendingMediaOperation||pendingMediaLoad||pendingSaveCount);return Boolean(pendingMediaOperation||pendingMediaLoad||pendingSaveCount)||savedSnapshot===null||snapshotPayload()!==savedSnapshot}
function canLeave(){if(page.busy||pendingSaveCount||pendingMediaOperation){toast('Aguarde a operação do card terminar.');return false}return !isDirty()||window.confirm(NAVIGATION_MESSAGE)}
function allowNavigation(){if(!canLeave())return false;documentGeneration+=1;return true}
page.beforeLeave(canLeave);
page.cleanup(()=>{handlePageHide();cropResizeObserver?.disconnect();delete window.__autocardApplyMediaCropStyle;delete window.__autocardSyncOverflow});
function hasPendingMediaWork(){return Boolean(pendingMediaOperation||pendingMediaLoad)}
function exportMediaReady(){const template=templates[current.template];return !hasPendingMediaWork()&&(!template?.media||!current.mediaId||(current.mediaStatus==='ready'&&Boolean(current.mediaUrl)))}
function exportHasOverflow(){const status=$('contentOverflow');return status?.dataset?.overflow==='true'||status?.getAttribute?.('data-overflow')==='true'}
function overflowLines(value){return String(value??'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean)}
function hasMeasuredOverflow(element){return [['scrollHeight','clientHeight'],['scrollWidth','clientWidth']].some(([scroll,client])=>{const scrollSize=element?.[scroll],clientSize=element?.[client];return Number.isFinite(scrollSize)&&Number.isFinite(clientSize)&&scrollSize>0&&scrollSize>clientSize})}
function renderedTextOverflow(canvas){const selector='.card-shell,.card-shell .card-pad,.card-shell h2,.card-shell .sub,.card-shell .body,.card-shell .highlight,.card-shell .requirements,.card-shell .requirements span,.card-shell .vacancy-description,.card-shell .vacancy-description p,.card-shell .vacancy-overflow,.card-shell .vacancy-apply,.card-shell .employee-copy,.card-shell .employee-start,.card-shell .card-footer';if(!selector||!canvas?.querySelectorAll)return false;return [...canvas.querySelectorAll(selector)].some(hasMeasuredOverflow)}
function graphicClipped(canvas) {
  // Measure frames rather than their intentionally cropped photos.
  const graphics = canvas.querySelectorAll('svg,.card-footer img,.birthday-photo,.employee-photo,.card-media-frame,.card-illustration,.card-placeholder,.accent-bar');
  for (const el of graphics) {
    const box = el.getBoundingClientRect?.();
    if (!box || !box.width || !box.height) continue;
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const bounds = parent.getBoundingClientRect();
      const css = getComputedStyle(parent);
      if ((parent === canvas || /hidden|clip|auto|scroll/.test(css.overflowX)) &&
          (box.left < bounds.left - 1 || box.right > bounds.right + 1)) return true;
      if ((parent === canvas || /hidden|clip|auto|scroll/.test(css.overflowY)) &&
          (box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1)) return true;
      if (parent === canvas) break;
    }
  }
  return false;
}
function syncOverflow(){
  const status=$('contentOverflow'),canvas=$('cardCanvas'),messages=[];
  applyFontScales(canvas);
  if(current.template==='vaga'){
    const items=[];
    for(const [key,one,many] of [['requisitos','requisito','requisitos'],['beneficios','benefício','benefícios']]){
      const n=overflowLines(current.values[key]).length-4;
      if(n>0)items.push(`${n} ${n===1?one:many}`);
    }
    if(items.length)messages.push(`Reduza ${items.join(' e ')} além do limite visual antes de exportar.`);
  }
  if(renderedTextOverflow(canvas))messages.push('Ajuste o texto cortado no preview antes de exportar.');
  if(graphicClipped(canvas))messages.push('Ajuste o elemento gráfico cortado na prévia antes de exportar.');
  const rect=canvas?.getBoundingClientRect?.();
  if(!rect||![rect.width,rect.height].every(n=>Number.isFinite(n)&&n>0))messages.push('Aguarde o preview obter dimensões válidas antes de exportar.');
  const overflow=messages.length>0;
  if(status){status.textContent=messages.join(' ');status.setAttribute('aria-live','polite');status.setAttribute('data-overflow',String(overflow));status.hidden=!overflow}
  for(const id of ['exportButton','exportPdfButton']) $(id).disabled=overflow||exportInProgress;
  return overflow;
}
function exportStillCurrent(generation,revision){const canvas=$('cardCanvas'),rect=canvas?.getBoundingClientRect?.();return generation===documentGeneration&&revision===editRevision&&exportMediaReady()&&!exportHasOverflow()&&Boolean(rect&&rect.width>0&&rect.height>0)}
function exportBlockedMessage(){if(!exportMediaReady())return 'Aguarde a imagem terminar de carregar antes de exportar.';if(exportHasOverflow())return $('contentOverflow')?.textContent||'Corrija o excesso de conteúdo antes de exportar.';return 'O card ainda não possui dimensões válidas para exportação.'}
function finishMediaOperation(operation,reload=true){if(pendingMediaOperation!==operation)return false;const previous=operation.previous,pendingLoad=previous.pendingLoad;if(pendingMediaLoad===pendingLoad){pendingMediaLoad=null;revokePendingMediaUrl(pendingLoad)}current.mediaId=previous.mediaId;current.mediaUrl=previous.mediaUrl;current.mediaCrop={...previous.mediaCrop};pendingMediaOperation=null;$('cropButton')?.classList.toggle('hidden',!current.mediaUrl);operation.mediaRestorePending=Boolean(current.mediaId&&!current.mediaUrl);if(operation.mediaRestorePending&&reload){const version=++mediaVersion;setMediaStatus('loading');loadMedia(current.mediaId,version,false)}else if(!operation.mediaRestorePending)setMediaStatus(previous.mediaStatus|| (current.mediaUrl?'ready':'idle'));return true}
function failMediaOperation(operation,statusMessage,toastMessage){if(!finishMediaOperation(operation))return false;if(!operation.mediaRestorePending)setMediaStatus('error',statusMessage);renderCard();toast(toastMessage);return true}
function mediaStateAfterCancellation(){setMediaStatus(current.mediaUrl?'ready':'idle');$('cropButton')?.classList.toggle('hidden',!current.mediaUrl)}
function revokePendingMediaUrl(holder){if(!holder?.mediaUrl)return;revokeMediaUrl(holder.mediaUrl);holder.mediaUrl=null}
function refreshReplacementSnapshot(){const operation=pendingMediaOperation;if(!operation||operation.mediaId!==null||operation.previous.mediaId!==current.mediaId||current.mediaStatus!=='ready')return;operation.previous=mediaSnapshot()}
function cancelMediaOperation(operation){if(pendingMediaOperation!==operation)return false;const preserveCrop=editRevision!==(operation.revision??operation.startedRevision),crop=preserveCrop?{...current.mediaCrop}:null;revokePendingMediaUrl(operation);finishMediaOperation(operation,false);if(crop)current.mediaCrop=crop;mediaVersion+=1;mediaStateAfterCancellation();renderCard();if(operation.mediaRestorePending){const version=++mediaVersion;setMediaStatus('loading');loadMedia(current.mediaId,version,false)}return true}
function waitForMediaLoad(mediaUrl){return page.image(mediaUrl)}
function mediaResponseCurrent(generation,revision,version,mediaId,replacement){return generation===documentGeneration&&revision===editRevision&&version===mediaVersion&&(!replacement&&current.mediaId===mediaId||replacement&&pendingMediaOperation===replacement)}
function currentMediaOperation(generation,version,mediaId,replacement){return generation===documentGeneration&&version===mediaVersion&&(!replacement&&current.mediaId===mediaId||replacement&&pendingMediaOperation===replacement)}
function retryInitialMediaLoad(mediaId,openCrop,loadToken){if(pendingMediaLoad===loadToken)pendingMediaLoad=null;const version=++mediaVersion;loadMedia(mediaId,version,openCrop)}
function clearMedia(){mediaVersion+=1;revokeMediaUrl(current.mediaUrl);current.mediaUrl=null;setMediaStatus('idle');$('cropButton')?.classList.add('hidden');return mediaVersion}
function invalidateMediaForNavigation(){const operation=pendingMediaOperation,loadToken=pendingMediaLoad;pendingMediaOperation=null;pendingMediaLoad=null;revokePendingMediaUrl(operation);revokePendingMediaUrl(loadToken);return clearMedia()}
function reloadCurrentMedia(){if(!current.mediaId)return;const version=++mediaVersion;setMediaStatus('loading');loadMedia(current.mediaId,version,false)}
async function loadMedia(mediaId,version,openCrop=false){const startedGeneration=documentGeneration,startedRevision=editRevision,replacement=pendingMediaOperation?.mediaId===mediaId&&pendingMediaOperation?.version===version?pendingMediaOperation:null,loadToken=replacement?null:{generation:startedGeneration,version,mediaId},mediaHolder=replacement||loadToken;if(loadToken)pendingMediaLoad=loadToken;setMediaStatus('loading');let mediaUrl=null;const stale=()=>!mediaResponseCurrent(startedGeneration,startedRevision,version,mediaId,replacement),revisionStale=()=>currentMediaOperation(startedGeneration,version,mediaId,replacement)&&startedRevision!==editRevision,release=()=>{if(pendingMediaLoad===loadToken)pendingMediaLoad=null;if(replacement)cancelMediaOperation(replacement);revokePendingMediaUrl(mediaHolder)};try{mediaUrl=await fetchAPIAsset(`/api/autocard/media/${mediaId}`);if(mediaHolder)mediaHolder.mediaUrl=mediaUrl;if(stale()){if(revisionStale()&&!replacement){revokePendingMediaUrl(mediaHolder);retryInitialMediaLoad(mediaId,openCrop,loadToken)}else release();return}await waitForMediaLoad(mediaUrl);if(stale()){if(revisionStale()&&!replacement){revokePendingMediaUrl(mediaHolder);retryInitialMediaLoad(mediaId,openCrop,loadToken)}else release();return}if(replacement){const previousUrl=current.mediaUrl;current.mediaId=mediaId;current.mediaUrl=mediaUrl;current.mediaCrop={...DEFAULT_MEDIA_CROP};mediaHolder.mediaUrl=null;pendingMediaOperation=null;editRevision+=1;setMediaStatus('ready');if(previousUrl!==mediaUrl)revokeMediaUrl(previousUrl)}else{revokeMediaUrl(current.mediaUrl);current.mediaUrl=mediaUrl;if(pendingMediaLoad===loadToken)pendingMediaLoad=null;mediaHolder.mediaUrl=null;setMediaStatus('ready');refreshReplacementSnapshot()}renderCard();applyMediaCropStyle();$('cropButton')?.classList.remove('hidden');if(openCrop)openCropEditor()}catch(error){revokePendingMediaUrl(mediaHolder);if(stale()){if(revisionStale()&&!replacement)retryInitialMediaLoad(mediaId,openCrop,loadToken);else release();return}if(replacement&&failMediaOperation(replacement,'Não foi possível carregar a imagem.',`Não foi possível carregar a imagem: ${error.message||'tente novamente.'}`))return;if(pendingMediaLoad===loadToken)pendingMediaLoad=null;current.mediaUrl=null;$('cropButton')?.classList.add('hidden');setMediaStatus('error');renderCard();toast(`Não foi possível carregar a imagem: ${error.message||'tente novamente.'}`)}}
function updateCropPreview(){if(!cropDraft)return;const frame=$('cropFrame'),zoom=$('cropZoom');frame?.style.setProperty('--crop-x',`${cropDraft.x*100}%`);frame?.style.setProperty('--crop-y',`${cropDraft.y*100}%`);frame?.style.setProperty('--crop-zoom',cropDraft.zoom);if(zoom)zoom.value=String(cropDraft.zoom);applyImageCropStyle($('cropImage'),cropDraft)}
function cropMetrics(){const frame=$('cropFrame'),image=$('cropImage'),{width:frameWidth,height:frameHeight}=elementSize(frame);return {frame,image,frameWidth,frameHeight,imageWidth:image?.naturalWidth||0,imageHeight:image?.naturalHeight||0}}
function moveCrop(dx,dy){const {frame,image,frameWidth,frameHeight,imageWidth,imageHeight}=cropMetrics();if(!cropDraft||!frame||!image||![frameWidth,frameHeight,imageWidth,imageHeight].every(value=>value>0))return;cropDraft=dragMediaCrop(cropDraft,{dx,dy,frameWidth,frameHeight,imageWidth,imageHeight});updateCropPreview()}
function elementSize(element){const width=element?.clientWidth||0,height=element?.clientHeight||0,rect=element?.getBoundingClientRect?.();return {width:width||rect?.width||0,height:height||rect?.height||0}}
function applyImageCropStyle(image,crop=current.mediaCrop){const frame=image?.parentElement;if(!image||!frame)return;const {width:frameWidth,height:frameHeight}=elementSize(frame);const style=cropRenderStyle(crop,{frameWidth,frameHeight,imageWidth:image.naturalWidth||0,imageHeight:image.naturalHeight||0});if(style)image.setAttribute('style',style);else image.addEventListener?.('load',()=>applyImageCropStyle(image,crop),{once:true})}
function cropFrameRatio(){const fallback=current.template==='novo_funcionario'?'9 / 16':'1 / 1',selector=current.template==='novo_funcionario'?'.employee-photo':'.birthday-photo',renderedFrame=document.querySelectorAll(`#cardCanvas ${selector}`)[0],{width,height}=elementSize(renderedFrame);return width>0&&height>0?`${width} / ${height}`:fallback}
function updateCropFrameRatio(){$('cropFrame')?.style.setProperty('--crop-frame-ratio',cropFrameRatio())}
function applyMediaCropStyle(){document.querySelectorAll('#cardCanvas .card-media, #cardCanvas .birthday-photo img, #cardCanvas .employee-photo img').forEach(image=>applyImageCropStyle(image,current.mediaCrop));updateCropFrameRatio();syncCropResizeObserver()}
function syncCropResizeObserver(){const ResizeObserverClass=typeof ResizeObserver==='function'?ResizeObserver:window.ResizeObserver;if(typeof ResizeObserverClass!=='function')return;if(!cropResizeObserver)cropResizeObserver=new ResizeObserverClass(entries=>{const cropFrame=$('cropFrame');for(const entry of entries||[]){if(entry.target===cropFrame){if($('cropDialog')?.open&&cropDraft)applyImageCropStyle($('cropImage'),cropDraft);continue}const image=entry.target?.querySelector?.('img');if(image)applyImageCropStyle(image,current.mediaCrop);updateCropFrameRatio()}});const targets=new Set();const cropFrame=$('cropFrame');if(cropFrame)targets.add(cropFrame);document.querySelectorAll('#cardCanvas .card-media-frame, #cardCanvas .birthday-photo, #cardCanvas .employee-photo').forEach(frame=>targets.add(frame));cropResizeTargets.forEach(target=>{if(!targets.has(target))cropResizeObserver.unobserve?.(target)});targets.forEach(target=>{if(!cropResizeTargets.has(target))cropResizeObserver.observe(target)});cropResizeTargets=targets}
window.__autocardApplyMediaCropStyle=applyMediaCropStyle;
function restoreCropFocus(){const opener=cropOpener;cropOpener=null;opener?.focus?.()}
function finishCropEditor(){const dialog=$('cropDialog'),opener=cropOpener;cropOpener=null;cropDraft=null;cropDrag=null;if(dialog?.open)dialog.close();opener?.focus?.()}
function openCropEditor(){if(!current.mediaUrl)return;cropOpener=document.activeElement;cropDraft={...normalizeMediaCrop(current.mediaCrop)};const image=$('cropImage'),dialog=$('cropDialog');updateCropFrameRatio();if(image)image.src=current.mediaUrl;dialog?.showModal();updateCropPreview();syncCropResizeObserver()}
function applyCrop(){if(!cropDraft)return;const nextCrop=normalizeMediaCrop(cropDraft);if(JSON.stringify(nextCrop)!==JSON.stringify(current.mediaCrop)){current.mediaCrop=nextCrop;editRevision+=1}renderCard();applyMediaCropStyle();finishCropEditor()}
function resetCrop(){cropDraft={...DEFAULT_MEDIA_CROP};updateCropPreview()}
function onCropPointerDown(event){const {frameWidth,frameHeight,imageWidth,imageHeight}=cropMetrics();if(!cropDraft||![frameWidth,frameHeight,imageWidth,imageHeight].every(value=>value>0))return;cropDrag={x:event.clientX,y:event.clientY,draft:{...cropDraft}};event.currentTarget?.setPointerCapture?.(event.pointerId)}
function onCropPointerMove(event){if(!cropDrag)return;const {frame,image,frameWidth,frameHeight,imageWidth,imageHeight}=cropMetrics();if(!frame||!image)return;cropDraft=dragMediaCrop(cropDrag.draft,{dx:event.clientX-cropDrag.x,dy:event.clientY-cropDrag.y,frameWidth,frameHeight,imageWidth,imageHeight});updateCropPreview()}
function onCropPointerEnd(event){if(!cropDrag)return;event.currentTarget?.releasePointerCapture?.(event.pointerId);cropDrag=null}
function onCropKeyDown(event){const step=event.shiftKey?24:8;const moves={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};if(!moves[event.key])return;event.preventDefault();moveCrop(...moves[event.key])}
function setupCropEditor(){const dialog=$('cropDialog'),frame=$('cropFrame'),zoom=$('cropZoom');if(!dialog||!frame||!zoom)return;$('cropButton').onclick=openCropEditor;$('cropClose').onclick=finishCropEditor;$('cropCancel').onclick=finishCropEditor;$('cropApply').onclick=applyCrop;$('cropReset').onclick=resetCrop;frame.addEventListener('pointerdown',onCropPointerDown);frame.addEventListener('pointermove',onCropPointerMove);frame.addEventListener('pointerup',onCropPointerEnd);frame.addEventListener('lostpointercapture',onCropPointerEnd);frame.addEventListener('keydown',onCropKeyDown);zoom.addEventListener('input',()=>{if(cropDraft)cropDraft=normalizeMediaCrop({...cropDraft,zoom:Number(zoom.value)}),updateCropPreview()});dialog.addEventListener('cancel',event=>{event.preventDefault();finishCropEditor()});dialog.addEventListener('close',()=>{cropDraft=null;cropDrag=null;restoreCropFocus()})}
function handlePageHide(){documentGeneration+=1;if($('cropDialog')?.open)finishCropEditor();invalidateMediaForNavigation()}
page.listen(window,'pagehide',handlePageHide);page.listen(window,'pageshow',event=>{if(event.persisted&&current.mediaId&&!current.mediaUrl)loadMedia(current.mediaId,mediaVersion)});const renderCardBeforeResize=renderCard;renderCard=(...args)=>{renderCardBeforeResize(...args);syncCropResizeObserver()};
const renderCardWithOverflow=renderCard;renderCard=(...args)=>{renderCardWithOverflow(...args);syncOverflow()};window.__autocardSyncOverflow=syncOverflow;
function renderGallery(){const groups=['Cards internos'];$('templateGallery').innerHTML=`<h2>Escolha o modelo para começar</h2><p class="gallery-intro">Personalize o conteúdo, confira a prévia e exporte seu card.</p>${groups.map(group=>`<div class="template-group"><h3>${group}</h3><div class="template-grid">${Object.entries(templates).filter(([key,t])=>activeTemplateKeys.includes(key)&&t.group===group).map(([key,t])=>`<button class="template-tile" type="button" data-template="${key}"><div class="wire" aria-hidden="true">${icon(t.defaultIcon,24)}<span>↗</span></div><strong>${t.label}</strong><small>${t.media?'Imagem ou ilustração + texto':'Texto estruturado e direto'}</small><span class="template-start">Usar modelo →</span></button>`).join('')}</div></div>`).join('')}`;document.querySelectorAll('#templateGallery [data-template]').forEach(button=>button.onclick=()=>selectTemplate(button.dataset.template));activateIcons()}
function selectTemplate(key,card=null){const t=templates[key];if(!t||!allowNavigation())return false;navigationConfirmed=false;editRevision=0;const version=invalidateMediaForNavigation();current={template:key,values:{...(card?.values||{})},icon:card?.icon||t.defaultIcon,illustration:card?.illustration||null,mode:card?.variant==='noir'?'dark':card?.variant==='beige'?'beige':card?.mode||'light',mediaSize:card?.mediaSize||'medium',mediaId:card?.mediaId||null,mediaUrl:null,mediaCrop:normalizeMediaCrop(card?.mediaCrop),mediaStatus:card?.mediaId?'loading':'idle',editingId:card?.id||null,fromHistory:Boolean(card)};$('templateGallery').classList.add('hidden');$('editorView').classList.remove('hidden');$('templateTitle').textContent=t.label;$('templateBadge').textContent=t.badge;$('templateGroup').textContent=t.group;$('backButton').textContent=card?'← Voltar ao histórico':'← Trocar modelo';prepareLayout(card);buildFields();mountFontControls();updateControls();setMediaStatus(current.mediaId?'loading':'idle');savedSnapshot=snapshotPayload();renderCard();if(current.mediaId)loadMedia(current.mediaId,version,false);return true}
function buildFields(){const t=templates[current.template];$('fields').innerHTML=t.fields.map(([id,label,max,placeholder])=>`<div class="field"><label for="field-${id}"><span>${label}</span><small id="count-${id}">0/${max}</small></label>${id==='corpo'||id==='regraPrincipal'||id==='descricao'||id==='requisitos'||id==='beneficios'?`<textarea id="field-${id}" maxlength="${max}" placeholder="${placeholder}">${esc(current.values[id])}</textarea>`:`<input id="field-${id}" maxlength="${max}" placeholder="${placeholder}" value="${esc(current.values[id])}">`}${fontControl(id,label)}</div>`).join('');t.fields.forEach(([id,,max])=>{const field=$(`field-${id}`);field.oninput=()=>{if(String(current.values[id]??'')!==field.value){current.values[id]=field.value;editRevision+=1}$(`count-${id}`).textContent=`${field.value.length}/${max}`;renderCard()};field.dispatchEvent(new Event('input'))});$('illustrationButton').classList.toggle('hidden',!t.media);$('imageButton').classList.toggle('hidden',!t.media);$('mediaSizeControl').classList.toggle('hidden',!t.media||t.layout==='employee')}
function updateControls(){document.querySelectorAll('[data-mode]').forEach(b=>{const active=b.dataset.mode===current.mode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});document.querySelectorAll('[data-size]').forEach(b=>{const active=b.dataset.size===current.mediaSize;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});$('iconPreview').innerHTML=icon(current.icon,18);activateIcons()}
function mediaHtml(t,theme){if(current.mediaUrl)return `<div class="card-media-frame"><img class="card-media" src="${current.mediaUrl}" style="${cropStyle(current.mediaCrop)}" alt=""></div>`;if(current.illustration)return `<div class="card-illustration" style="background:${theme.muted};color:${theme.accent}">${icon(current.illustration,Math.round(mediaHeight()*.45))}</div>`;return `<div class="card-placeholder" style="background:${theme.muted};color:${theme.subtext}">${icon('image',28)}<small>Escolha uma imagem ou ilustração</small></div>`}
function mediaHeight(){return {small:88,medium:132,large:176}[current.mediaSize]||132}
function renderCard(){if(!current.template)return;const t=templates[current.template],v=current.values, dark=current.mode==='dark', theme=dark?{bg:'#171716',header:'#282722',text:'#fff',subtext:'#d6bd8b',accent:'#c9a86a',muted:'#302e28'}:{bg:'#f6f1e9',header:'#1d1d1b',text:'#171716',subtext:'#746653',accent:'#b99a61',muted:'#e8e0d4'};const title=esc(v.titulo)||'Título';let body='';if(t.layout==='alert')body=`<div class="card-shell alert" style="background:${theme.bg};color:${theme.text}"><div class="accent-bar" style="background:${theme.accent}"></div><div class="card-pad"><div class="card-kicker" style="color:${theme.subtext}">${icon(current.icon,18)} COMUNICADO OFICIAL</div><h2>${title}</h2><p class="sub" style="color:${theme.subtext}">${esc(v.subtitulo)}</p><div class="highlight" style="background:${theme.muted}">${esc(v.regraPrincipal)}</div><p class="body">${esc(v.corpo)}</p>${footer(theme)}</div></div>`;else if(t.layout==='event')body=`<div class="card-shell" style="background:${theme.bg};color:${theme.text}">${current.mediaId?mediaHtml(t,theme):''}<div class="card-pad"><div class="date-box" style="background:${theme.header};color:${theme.accent}">${esc((v.data||'--').slice(0,5))}</div><div class="card-kicker" style="color:${theme.subtext}">${icon(current.icon,16)} EVENTO</div><h2>${title}</h2><p class="sub" style="color:${theme.subtext}">${esc(v.subtitulo)}</p><p class="body">${esc(v.corpo)}</p>${footer(theme)}</div></div>`;else if(t.layout==='birthday' && v._birthdayLayout==='centered-v1')body=`<div class="card-shell birthday birthday-centered" style="background:${theme.header};color:#fff"><div class="card-kicker" style="color:${theme.accent}">ANIVERSARIANTE</div><div class="birthday-photo">${current.mediaUrl?`<img src="${current.mediaUrl}" style="${cropStyle(current.mediaCrop)}" alt="">`:icon(current.icon,58)}</div><div class="birthday-identity"><h2>${title}</h2><p class="sub birthday-date">${esc(v.data)}</p></div>${footer(theme)}</div>`;else if(t.layout==='birthday')body=`<div class="card-shell birthday" style="background:${theme.header};color:#fff"><div class="card-kicker" style="color:${theme.accent}">ANIVERSARIANTE <span>${esc(v.data)}</span></div><div class="birthday-photo">${current.mediaUrl?`<img src="${current.mediaUrl}" style="${cropStyle(current.mediaCrop)}" alt="">`:icon(current.icon,58)}</div><h2>${title}</h2><p class="sub" style="color:${theme.accent}">${esc(v.subtitulo)}</p>${footer(theme)}</div>`;else if(t.layout==='vacancy')body=`<div class="card-shell" style="background:${theme.bg};color:${theme.text}"><div class="card-pad"><div class="card-kicker" style="color:${theme.subtext}">${icon(current.icon,18)} VAGA</div><h2>${title}</h2><p class="sub" style="color:${theme.subtext}">${esc(v.subtitulo)}</p><div class="requirements">${(v.corpo||'Adicione requisitos').split('\n').filter(Boolean).slice(0,6).map(x=>`<span style="background:${theme.muted}">${esc(x)}</span>`).join('')}</div>${footer(theme,v.data)}</div></div>`;else body=`<div class="card-shell" style="background:${theme.bg};color:${theme.text}">${t.media?mediaHtml(t,theme):''}<div class="card-pad"><div class="card-kicker" style="color:${theme.subtext}">${icon(current.icon,18)} ${esc(t.badge).toUpperCase()}</div><h2>${title}</h2><p class="sub" style="color:${theme.subtext}">${esc(v.subtitulo)}</p><p class="body">${esc(v.corpo)}</p>${footer(theme,v.data)}</div></div>`;$('cardCanvas').innerHTML=body;$('cardCanvas').style.setProperty('--media-height',`${mediaHeight()}px`);applyMediaCropStyle();activateIcons()}
function footer(theme,value=''){const logo=theme.bg==='#171716'?'/assets/ownerinc-wordmark-white.webp':'/assets/ownerinc-wordmark-black.webp';return `<div class="card-footer" style="border-color:${theme.muted};color:${theme.subtext}"><span>${esc(value)}</span><img src="${logo}" alt="Ownerinc" style="filter:none"></div>`}
function openAssets(mode){assetMode=mode;$('assetTitle').textContent=mode==='icon'?'Biblioteca de ícones':'Biblioteca de ilustrações';$('assetSearch').value='';renderAssets();$('assetDialog').showModal()}
function renderAssets(){const list=searchAssets(assetMode,$('assetSearch').value);$('assetGrid').innerHTML=list.map(({id,title})=>`<button type="button" aria-label="Selecionar ${esc(title)}" title="${esc(title)} (${id})" class="${(assetMode==='icon'?current.icon:current.illustration)===id?'selected':''}" data-asset="${id}">${icon(id,26)}</button>`).join('');const feedback=$('assetSearchStatus');if(feedback)feedback.textContent=list.length?'':`Nenhum${assetMode==='icon'?' ícone encontrado':'a ilustração encontrada'} para esta busca.`;const clear=$('assetSearchClear');if(clear){clear.hidden=!$('assetSearch').value;clear.onclick=()=>{$('assetSearch').value='';renderAssets();$('assetSearch').focus()}}document.querySelectorAll('[data-asset]').forEach(b=>b.onclick=()=>{if(assetMode==='icon'){if(current.icon!==b.dataset.asset){current.icon=b.dataset.asset;editRevision+=1}}else if(current.illustration!==b.dataset.asset){current.illustration=b.dataset.asset;editRevision+=1}$('assetDialog').close();updateControls();renderCard()});activateIcons()}
async function api(path,options={}){try{return await fetchAPI(path,options)}catch(error){throw new Error(error.message||'Não foi possível concluir a operação.')}}
async function upload(file){const startedGeneration=documentGeneration,startedRevision=editRevision,startedVersion=mediaVersion,startedMediaId=current.mediaId,operation={generation:startedGeneration,version:startedVersion,mediaId:null,previous:mediaSnapshot(),startedRevision};pendingMediaOperation=operation;const previewUrl=page.objectURL(file);const dimensions=await page.image(previewUrl).then(image=>[image.naturalWidth,image.naturalHeight]).catch(()=>null).finally(()=>revokeMediaUrl(previewUrl));const sameDocumentMedia=startedGeneration===documentGeneration&&startedVersion===mediaVersion&&current.mediaId===startedMediaId;if(sameDocumentMedia)operation.previous=mediaSnapshot();if(!sameDocumentMedia||startedRevision!==editRevision||pendingMediaOperation!==operation){if(pendingMediaOperation===operation)cancelMediaOperation(operation);return}if(!dimensions||dimensions.some(value=>value<500)){failMediaOperation(operation,'Não foi possível carregar a imagem.','Use uma imagem com pelo menos 500 × 500 px.');return}if(file.size>3*1024*1024){failMediaOperation(operation,'Não foi possível carregar a imagem.','A imagem deve ter no máximo 3 MB.');return}revokePendingMediaUrl(pendingMediaLoad);pendingMediaLoad=null;operation.revision=++editRevision;const uploadVersion=++mediaVersion;operation.version=uploadVersion;setMediaStatus('uploading');try{const data=await api('/api/autocard/media',{method:'POST',headers:{'content-type':file.type},body:file});if(startedGeneration!==documentGeneration||editRevision!==operation.revision||uploadVersion!==mediaVersion||pendingMediaOperation!==operation){if(pendingMediaOperation===operation)cancelMediaOperation(operation);return}if(!data?.id)throw new Error('upload inválido');operation.mediaId=data.id;const version=++mediaVersion;operation.version=version;setMediaStatus('loading');loadMedia(data.id,version,true)}catch(error){if(startedGeneration!==documentGeneration||editRevision!==operation.revision||pendingMediaOperation!==operation){if(pendingMediaOperation===operation)cancelMediaOperation(operation);return}failMediaOperation(operation,'Não foi possível enviar a imagem.',`Não foi possível enviar a imagem: ${error.message||'tente novamente.'}`)}}
async function saveCard(){const startedGeneration=documentGeneration,startedRevision=editRevision,name=prompt('Nome do card:',current.values.titulo||'Card sem título');if(name===null)return;const normalizedName=name.trim();if(!normalizedName||normalizedName.length>120){toast('O nome do card deve ter entre 1 e 120 caracteres.');return}const button=$('saveButton');button.disabled=true;button.textContent='Salvando…';pendingSaveCount+=1;try{const payload={name:normalizedName,template:current.template,values:{...current.values},icon:current.icon,illustration:current.illustration,mode:current.mode,variant:variantForMode(current.mode),mediaSize:current.mediaSize,mediaId:current.mediaId,mediaCrop:current.mediaCrop};const saved=current.editingId?await api(`/api/autocard/cards/${current.editingId}`,{method:'PUT',body:JSON.stringify(payload)}):await api('/api/autocard/cards',{method:'POST',body:JSON.stringify(payload)});if(startedGeneration!==documentGeneration)return;current.editingId=saved.id;if(startedRevision===editRevision)savedSnapshot=snapshotPayload();toast('Card salvo no histórico compartilhado.')}catch(error){if(startedGeneration===documentGeneration)throw error}finally{pendingSaveCount=Math.max(0,pendingSaveCount-1);button.disabled=false;button.textContent='Salvar'}}
async function openSavedCard(id){if(page.busy||pendingSaveCount||pendingMediaOperation)return;const cardLoadToken=++historyCardLoadToken;if(!showTab('create'))return;const startedGeneration=documentGeneration,startedRevision=editRevision;savedSnapshot=snapshotPayload();try{const card=await api(`/api/autocard/cards/${id}`);if(cardLoadToken!==historyCardLoadToken||startedGeneration!==documentGeneration||startedRevision!==editRevision)return;savedSnapshot=snapshotPayload();selectTemplate(card.template,card)}catch(error){if(cardLoadToken!==historyCardLoadToken||startedGeneration!==documentGeneration||startedRevision!==editRevision)return;toast('Não foi possível abrir o card.')}}
function savedQuery(){const search=$('savedSearch').value,filter=document.querySelector('.filter.active')?.dataset.template||'';return {search,filter,key:JSON.stringify([search,filter])}}
function reloadSaved(){savedOffset=0;loadSaved(0).catch(e=>toast(e.message))}
async function loadSaved(offset = savedOffset){const {search,filter,key}=savedQuery();if(savedQueryKey!==null&&savedQueryKey!==key){savedOffset=0;offset=0}savedQueryKey=key;const startedGeneration=documentGeneration,requestToken=++savedRequestToken;savedOffset=offset;const pagination=$('savedPagination'),isCurrent=()=>startedGeneration===documentGeneration&&requestToken===savedRequestToken&&key===savedQueryKey;setPaginationBusy(pagination,true);try{const response=await fetchAPIPage(`/api/autocard/cards?search=${encodeURIComponent(search)}&template=${encodeURIComponent(filter)}&limit=20&offset=${offset}`);if(!isCurrent())return;const cards=Array.isArray(response?.data)?response.data:[],total=Number.isFinite(response?.total)?response.total:cards.length,lastOffset=Math.max(0,Math.ceil(total/SAVED_PAGE_SIZE)-1)*SAVED_PAGE_SIZE;savedTotal=total;if(!cards.length&&offset>0&&total>0&&lastOffset!==offset)return loadSaved(lastOffset);$('savedList').innerHTML=cards.map(c=>`<article class="saved-card"><header><span>${esc(templates[c.template]?.badge||c.template)}</span><time>${new Date(c.updatedAt).toLocaleDateString('pt-BR')}</time></header><strong>${esc(c.name)}</strong><div class="actions"><button type="button" data-edit="${c.id}" aria-label="Editar ${esc(c.name)}">Editar</button><button type="button" data-copy="${c.id}">Duplicar</button><button type="button" data-delete="${c.id}" aria-label="Excluir ${esc(c.name)}">Excluir</button></div></article>`).join('');$('savedEmpty').classList.toggle('hidden',cards.length>0);document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openSavedCard(b.dataset.edit));document.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>api(`/api/autocard/cards/${b.dataset.copy}/duplicate`,{method:'POST'}).then(()=>loadSaved()).then(()=>toast('Card duplicado.')).catch(()=>toast('Não foi possível duplicar o card.')));document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{if(confirm('Excluir este card?'))api(`/api/autocard/cards/${b.dataset.delete}`,{method:'DELETE'}).then(()=>loadSaved()).then(()=>toast('Card excluído.')).catch(()=>toast('Não foi possível excluir o card.'))});renderPagination(pagination,total,savedOffset,SAVED_PAGE_SIZE,nextOffset=>{if(!isCurrent())return;loadSaved(nextOffset).catch(e=>toast(e.message))})}catch(error){if(isCurrent()){renderPagination(pagination,savedTotal,savedOffset,SAVED_PAGE_SIZE,nextOffset=>loadSaved(nextOffset).catch(e=>toast(e.message)));throw error}}finally{if(isCurrent())setPaginationBusy(pagination,false)}}
function showTab(tab){const active=document.querySelector('.tab.active')?.dataset.tab;if(active===tab)return true;if(!allowNavigation())return false;invalidateMediaForNavigation();document.querySelectorAll('.tab').forEach(b=>{const selected=b.dataset.tab===tab;b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected))});$('createView').classList.toggle('hidden',tab!=='create');$('savedView').classList.toggle('hidden',tab!=='saved');if(tab==='saved')loadSaved().catch(e=>toast(e.message));else if(current.mediaId)reloadCurrentMedia();return true}
function buildFilters(){const filters=[['','Todos'],...activeTemplateKeys.map(key=>[key,templates[key].badge])];$('savedFilters').innerHTML=filters.map(([key,label],index)=>`<button class="filter${index===0?' active':''}" data-template="${key}">${label}</button>`).join('');document.querySelectorAll('.filter').forEach(button=>button.onclick=()=>{document.querySelectorAll('.filter').forEach(item=>item.classList.remove('active'));button.classList.add('active');reloadSaved()})}
function handleBeforeUnload(event){if(navigationConfirmed||!isDirty())return;event.preventDefault?.();event.returnValue=''}
async function exportCard(type='PNG'){
  const startedGeneration=documentGeneration,startedRevision=editRevision,button=$(type==='PDF'?'exportPdfButton':'exportButton');
  if(!button||exportInProgress||!page.active)return;
  const wasDisabled=button.disabled,previousText=button.textContent;
  const recheck=()=>{if(!page.active)return false;syncOverflow();const ready=exportStillCurrent(startedGeneration,startedRevision);if(ready)button.disabled=true;return ready};
  if(!recheck()){toast(exportBlockedMessage());return}
  exportInProgress=true;button.disabled=true;button.textContent=`Gerando ${type}…`;toast(button.textContent);
  try{
    if(document.fonts?.ready){
      if(!recheck()){toast(exportBlockedMessage());return}
      try{await page.wait(document.fonts.ready)}catch{}
      if(startedGeneration!==documentGeneration||startedRevision!==editRevision)return;
      if(!recheck()){toast(exportBlockedMessage());return}
    }
    if(startedGeneration!==documentGeneration||startedRevision!==editRevision)return;
    if(!recheck()){toast(exportBlockedMessage());return}
    const canvas=$('cardCanvas'),images=[...canvas.querySelectorAll('img')];
    for(const img of images){
      if(typeof img.decode==='function'){
        if(!recheck()){toast(exportBlockedMessage());return}
        try{await page.wait(img.decode())}catch{if(startedGeneration===documentGeneration&&startedRevision===editRevision)toast('A imagem ainda não está pronta para exportação.');return}
        if(startedGeneration!==documentGeneration||startedRevision!==editRevision)return;
        if(!recheck()){toast(exportBlockedMessage());return}
      }else if(!img.complete){toast('A imagem ainda não está pronta para exportação.');return}
    }
    if(startedGeneration!==documentGeneration||startedRevision!==editRevision)return;
    if(!recheck()){toast(exportBlockedMessage());return}
    const rect=canvas.getBoundingClientRect();const width=rect.width;const height=rect.height;const scale=1080/width;
    // Supplying the target avoids html2canvas flooring fractional scaled bounds.
    const raster=document.createElement('canvas');
    raster.width=1080;raster.height=cardHeight();
    const rendered=await page.wait(html2canvas(canvas,{canvas:raster,scale,width,height,backgroundColor:null,
      onclone(_document,clonedCanvas){
        // The clone may lose the page scrollbar; keep the measured preview geometry.
        clonedCanvas.style.width=`${width}px`;
        clonedCanvas.style.height=`${height}px`;
      }
    }));
    if(startedGeneration!==documentGeneration||startedRevision!==editRevision)return;
    if(!recheck()){toast(exportBlockedMessage());return}
    const image=rendered.toDataURL('image/png');
    if(!recheck())return;
    if(type==='PDF'){
      const pdf=new window.jspdf.jsPDF({orientation:'portrait',unit:'pt',format:[810,cardHeight()*.75],compress:true});
      pdf.addImage(image,'PNG',0,0,810,cardHeight()*.75);
      pdf.save(`card-ownerinc-${current.template}.pdf`);
    }else{
      const link=document.createElement('a');link.download=`card-ownerinc-${current.template}.png`;link.href=image;link.click();
    }
    toast(`${type} gerado; download solicitado ao navegador.`);
  }catch(error){if(startedGeneration===documentGeneration&&startedRevision===editRevision)toast('Não foi possível exportar o card.')}
  finally{exportInProgress=false;if(page.active){button.textContent=previousText;const overflow=syncOverflow();if(!overflow)button.disabled=wasDisabled}}
}
// Native focus scrolling does not account for the overlapping sticky actions.
$('exportPdfButton').onclick=()=>exportCard('PDF');
const editorPanel = document.querySelector('.editor-panel');
if (editorPanel) page.listen(editorPanel, 'focusin', event => {
  const target = event.target;
  const actions = editorPanel.querySelector('.editor-actions.bottom');
  if (!actions || actions.contains(target) || !target.getBoundingClientRect) return;
  const box = target.getBoundingClientRect();
  const bar = actions.getBoundingClientRect();
  const top = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
  if (box.bottom > bar.top - 12 || box.top < top + 12) {
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
});
page.listen(window,'beforeunload',handleBeforeUnload);document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));$('backButton').onclick=()=>{if(current.fromHistory)showTab('saved');else if(allowNavigation()){invalidateMediaForNavigation();$('editorView').classList.add('hidden');$('templateGallery').classList.remove('hidden')}};$('iconButton').onclick=()=>openAssets('icon');$('illustrationButton').onclick=()=>openAssets('illustration');$('assetSearch').oninput=renderAssets;$('savedSearch').oninput=reloadSaved;$('saveButton').onclick=()=>{if(!page.busy&&!pendingSaveCount)saveCard().catch(e=>toast(e.message))};$('exportButton').onclick=()=>exportCard();$('imageButton').onclick=()=>{const input=$('imageInput');input.value='';input.click()};$('imageInput').onchange=e=>{const input=e.target;const file=input.files?.[0];try{if(file)upload(file).catch(e=>toast(e.message))}finally{input.value=''}};document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{if(current.mode!==b.dataset.mode){current.mode=b.dataset.mode;editRevision+=1}updateControls();renderCard()});document.querySelectorAll('[data-size]').forEach(b=>b.onclick=()=>{if(current.mediaSize!==b.dataset.size){current.mediaSize=b.dataset.size;editRevision+=1}updateControls();renderCard()});$('helpButton').onclick=()=>toast('Escolha um modelo, preencha os campos e salve ou exporte o card.');buildFilters();renderGallery();setupCropEditor();
}
