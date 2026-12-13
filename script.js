const $ = id => document.getElementById(id);
const STORE='miBiblioteca_v1';
const CUSTOM_CODES_STORE='miBiblioteca_customCodes_v1';
let customShareCodes=JSON.parse(localStorage.getItem(CUSTOM_CODES_STORE)||'{}');
let books=JSON.parse(localStorage.getItem(STORE)||'[]'), user=JSON.parse(localStorage.getItem('miBiblioteca_user')||'null');
let currentBookId=null,currentChapter=0,coverData='',readerBookId=null,readerChapter=0,readerPage=0,ratingValue=0,sharedReaderBook=null,isSharedReader=false;
let audioChunks=[],audioIndex=0,audioMode='editor',audioPreparedText='',audioPlaying=false;

const saveAll=()=>localStorage.setItem(STORE,JSON.stringify(books));
const uid=()=>Math.random().toString(36).slice(2,9);
const makeBookCode=()=>`BIB-${Math.random().toString(36).slice(2,8).toUpperCase()}`;

function ensureBookCodes(){
  let changed=false;
  books.forEach(b=>{
    if(!b.shareCode){
      b.shareCode=makeBookCode();
      changed=true;
    }
  });
  if(changed)saveAll();
}

function findBookByCode(value){
  const code=String(value||'').trim().toUpperCase().replace(/\s+/g,'');
  const ownBook=books.find(b=>String(b.shareCode||'').toUpperCase()===code);
  if(ownBook)return ownBook;
  const saved=customShareCodes[code];
  if(!saved)return null;
  return {...saved,id:'custom-shared-'+code,ratings:[],shareCode:'',chapters:(saved.chapters||[]).map(c=>({...c}))};
}

function encodeBookForSharing(book){
  const payload={
    version:2,
    title:book.title,
    author:book.author,
    genre:book.genre,
    description:book.description,
    cover:book.cover||'',
    chapters:(book.chapters||[]).map(c=>({title:c.title||'',text:c.text||''}))
  };
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  let binary='';
  for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);
  return 'BIB2-'+btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

function decodeSharedBook(code){
  try{
    const raw=code.trim().replace(/^BIB2-/i,'').replace(/-/g,'+').replace(/_/g,'/');
    const binary=atob(raw);
    const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
    const data=JSON.parse(new TextDecoder().decode(bytes));
    if(data.version!==2||!data.title||!Array.isArray(data.chapters))return null;
    const stableId='shared-'+Array.from(code).reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7).toString(36);
    return {...data,id:stableId,ratings:[],shareCode:'',created:new Date().toISOString()};
  }catch(e){
    return null;
  }
}

function accessBookByCode(){
  const input=$('accessBookCode');
  const message=$('accessCodeMessage');
  const code=input.value.trim();

  if(!code){
    message.textContent='Pega primero el código que te compartieron.';
    message.classList.add('error');
    return;
  }

  let book=null;
  if(/^BIB2-/i.test(code))book=decodeSharedBook(code);
  else book=findBookByCode(code);

  if(!book){
    message.textContent='El código no es válido o está incompleto. Copia y pega el código completo.';
    message.classList.add('error');
    return;
  }

  message.textContent='¡Libro encontrado! Abriendo modo lectura…';
  message.classList.remove('error');
  input.value='';

  if(/^BIB2-/i.test(code)||String(book.id).startsWith('custom-shared-')){
    sharedReaderBook=book;
    isSharedReader=true;
    document.body.classList.add('reader-guest');
    openReader(book.id,0);
  }else{
    isSharedReader=false;
    sharedReaderBook=null;
    openDetail(book.id);
  }
}

const escapeHTML=s=>String(s??'').replace(/[&<>"']/g,c=>({
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&#39;'
}[c]));

function toast(msg){
  $('toast').textContent=msg;
  $('toast').classList.add('show');
  setTimeout(()=>$('toast').classList.remove('show'),2400);
}

function showView(name){
  if(name!=='chapters'&&name!=='reader'&&'speechSynthesis'in window&&speechSynthesis.speaking){
    stopAudioPlayback();
  }
  document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden'));
  $(name+'View').classList.remove('hidden');
  document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  window.scrollTo(0,0);
  if(name==='books')renderBooks();
  if(name==='home')renderHome();
}

function setTheme(theme){
  document.body.classList.remove('theme-rose','theme-night','theme-sage','theme-white','theme-purple');
  if(theme&&theme!=='lavender')document.body.classList.add('theme-'+theme);
  localStorage.setItem('miBiblioteca_theme',theme||'lavender');
  if($('readerTheme'))$('readerTheme').value=theme||'white';
}

function applyUser(){
  if(!user)return;
  $('welcome').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('sideName').textContent=user.name;
  $('topGreeting').textContent='Hola, '+user.name+' ✦';
  setTheme(user.color||'lavender');
  renderHome();
}

function bookById(id){
  return books.find(b=>b.id===id);
}

function coverMarkup(book,cls='book-cover'){
  return `<div class="${cls}">${
    book.cover
      ? `<img src="${book.cover}" alt="Portada de ${escapeHTML(book.title)}">`
      : `<div class="cover-placeholder">${escapeHTML(book.title)}</div><span class="cover-author">${escapeHTML(book.author)}</span>`
  }</div>`;
}

function cardMarkup(b){
  return `<div class="book-card" data-open="${b.id}">
    ${coverMarkup(b)}
    <h4>${escapeHTML(b.title)}</h4>
    <p>${escapeHTML(b.author)} · ${b.chapters.length} capítulo(s)</p>
  </div>`;
}

function renderHome(){
  let target=$('recentBooks');
  target.innerHTML=books.slice(0,4).map(cardMarkup).join('');
  $('homeEmpty').classList.toggle('hidden',books.length>0);
  target.classList.toggle('hidden',books.length===0);
  bindBookCards();
}

function renderBooks(){
  let q=($('searchBooks').value||'').toLowerCase();
  let list=books.filter(b=>(b.title+' '+b.author).toLowerCase().includes(q));
  $('allBooks').innerHTML=list.map(cardMarkup).join('');
  $('booksEmpty').classList.toggle('hidden',list.length>0);
  $('allBooks').classList.toggle('hidden',list.length===0);
  bindBookCards();
}

function bindBookCards(){
  document.querySelectorAll('[data-open]').forEach(el=>{
    el.onclick=()=>openDetail(el.dataset.open);
  });
}

document.querySelectorAll('[data-view]').forEach(el=>{
  el.addEventListener('click',()=>{
    let v=el.dataset.view;
    if(v==='create')resetBookForm();
    showView(v);
  });
});

$('enterLibrary').onclick=()=>{
  let name=$('readerName').value.trim();
  if(!name){
    toast('Escribe tu nombre para continuar.');
    return;
  }
  user={
    name,
    color:$('favoriteColor').value,
    genre:$('favoriteGenre').value
  };
  localStorage.setItem('miBiblioteca_user',JSON.stringify(user));
  applyUser();
};

$('changeProfile').onclick=()=>{
  $('readerName').value=user?.name||'';
  $('favoriteColor').value=user?.color||'lavender';
  $('favoriteGenre').value=user?.genre||'Romance';
  $('welcome').classList.remove('hidden');
  $('app').classList.add('hidden');
};

function resetBookForm(){
  currentBookId=null;
  coverData='';
  $('bookForm').reset();
  $('coverPreview').innerHTML='<span class="upload-symbol">＋</span><strong>Agregar portada</strong><small>JPG, PNG o WEBP</small>';
  $('editorHeading').textContent='Crear un libro';
}

$('coverInput').onchange=e=>{
  let f=e.target.files[0];
  if(!f)return;
  if(!f.type.startsWith('image/')){
    toast('Selecciona un archivo de imagen.');
    return;
  }

  const url=URL.createObjectURL(f);
  const img=new Image();

  img.onload=()=>{
    const maxW=520,maxH=760;
    const scale=Math.min(1,maxW/img.width,maxH/img.height);
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(img.width*scale);
    canvas.height=Math.round(img.height*scale);
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    coverData=canvas.toDataURL('image/jpeg',.72);
    $('coverPreview').innerHTML=`<img src="${coverData}" alt="Vista previa de portada">`;
    URL.revokeObjectURL(url);
  };

  img.onerror=()=>{
    URL.revokeObjectURL(url);
    toast('No se pudo cargar la portada. Prueba con JPG o PNG.');
  };

  img.src=url;
};

$('bookForm').onsubmit=e=>{
  e.preventDefault();

  let oldBook=currentBookId?bookById(currentBookId):null;

  let b={
    id:currentBookId||uid(),
    title:$('bookTitle').value.trim(),
    author:$('bookAuthor').value.trim(),
    genre:$('bookGenre').value,
    description:$('bookDescription').value.trim(),
    cover:coverData||(oldBook?.cover||''),
    chapters:oldBook?.chapters||[],
    ratings:oldBook?.ratings||[],
    shareCode:oldBook?.shareCode||makeBookCode(),
    created:oldBook?.created||new Date().toISOString()
  };

  if(!currentBookId)books.unshift(b);
  currentBookId=b.id;
  saveAll();
  openChapters(b.id);
  toast('Libro guardado. ¡A escribir!');
};

function openChapters(id){
  currentBookId=id;
  let b=bookById(id);
  if(!b.chapters.length)b.chapters.push({title:'',text:''});
  currentChapter=0;
  renderChapterEditor();
  showView('chapters');
}

function renderChapterEditor(){
  let b=bookById(currentBookId);
  if(!b)return;

  audioPreparedText='';
  $('audioControls').classList.add('hidden');
  $('audioStatus').textContent='Primero termina de escribir y guarda tu capítulo para preparar la narración.';
  $('chapterBookTitle').textContent=b.title;

  $('chapterList').innerHTML=b.chapters.map((c,i)=>`
    <button class="chapter-item ${i===currentChapter?'active':''}" data-ch="${i}">
      Capítulo ${i+1}
      <small>${escapeHTML(c.title||'Sin subtítulo')}</small>
    </button>
  `).join('');

  document.querySelectorAll('[data-ch]').forEach(x=>{
    x.onclick=()=>{
      saveCurrentChapter(false);
      currentChapter=Number(x.dataset.ch);
      renderChapterEditor();
    };
  });

  let c=b.chapters[currentChapter]||{title:'',text:''};
  $('chapterNumber').textContent='CAPÍTULO '+(currentChapter+1);
  $('chapterTitle').value=c.title;
  $('chapterText').value=c.text;
  updateWordCount();
}

function updateWordCount(){
  const text=$('chapterText').value.trim();
  const words=text?text.split(/\s+/).length:0;
  $('wordCount').textContent=words+' palabras';
}

$('chapterText').addEventListener('input',updateWordCount);