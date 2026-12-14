'use strict';

const app = document.querySelector('#app');
document.querySelector('.skip').addEventListener('click',event=>{
  event.preventDefault();
  app.focus();
});
const statuses = ['Qabul qilindi', 'Tayyorlanmoqda', 'Yo‘lda', 'Yetkazildi', 'Bekor qilindi'];
const cakeCategories = ['tug', 'toy', 'maxsus'];
const cakeSizes = ['1 kg','2 kg','3 kg'];
const portions = ['8–10 kishi','14–16 kishi','22–25 kishi'];
const flavors = ['Vanil','Shokolad','Qulupnay','Pista','Karamel'];
const colors = ['Asosiy','Pushti','Oq','Krem','Yashil'];
const designs = ['Klassik','Gullar bilan','Mevalar bilan','Minimal'];
const times = ['09:00 – 12:00','12:00 – 15:00','15:00 – 18:00','18:00 – 22:00'];
const payments = ['Yetkazilganda naqd','Operator bilan kelishish'];
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const money = value => new Intl.NumberFormat('uz-UZ').format(value) + ' so‘m';
const dateTime = value => value ? new Intl.DateTimeFormat('uz-UZ',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tashkent'}).format(new Date(value)) : 'Hali kirmagan';
const orderNumber = id => 'SG-' + String(id).padStart(5,'0');
const getStored = (key,fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
};

const legacy = getStored('sweetgift-store-v1',{});
const legacyColors = {'#f4d6dc':'Pushti','#fff':'Oq','#e8d9b5':'Krem','#9cc59a':'Yashil'};
const legacyCart = (legacy.cart ?? []).map(item => ({
  id:item.id, quantity:item.q, options:{
    size:item.selection?.size ?? 0, portions:item.selection?.por ?? 0, flavor:item.selection?.fl ?? 'Vanil',
    color:legacyColors[item.selection?.col] ?? 'Asosiy', design:item.selection?.dec ?? 'Klassik',
    text:item.selection?.txt ?? '', note:item.selection?.note ?? '', premium:!!item.selection?.v
  }
}));
let cart = getStored('sg.cart',legacyCart);
let favorites = new Set(getStored('sg.favorites',legacy.favorites ?? []));
let receipts = getStored('sg.receipts',[]);
let pendingOrder = getStored('sg.pending','');
let category = '', search = '', sort = '', tab = 'orders', editing = null;
let catalog = [], categories = {}, user = null, panel = null, today = '';
let noticeTimer, renderCounter = 0, panelBusy = false;
const byId = id => catalog.find(item => item.id === id);
const defaults = () => ({size:0,portions:0,flavor:'Vanil',color:'Asosiy',design:'Klassik',text:'',note:'',premium:false});

function store(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch { notify('Brauzer ma’lumotlarni saqlashga ruxsat bermadi.'); }
}
function notify(message) {
  const notice = document.querySelector('#notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; },3200);
}
async function api(url,data) {
  const result = await fetch('/api/' + url,data === undefined ? undefined : {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  });
  const payload = await result.json();
  if (!result.ok) throw Object.assign(new Error(payload.error),{status:result.status});
  return payload;
}
async function loadCatalog() {
  ({products:catalog,categories,today} = await api('catalog'));
}
function route() {
  return location.hash.slice(1).split('/');
}
function showRoute(name) {
  location.hash = name;
}
function badge() {
  document.querySelector('#cart-count').textContent = cart.reduce((sum,item) => sum + item.quantity,0);
}
function putCart() {
  pendingOrder = '';
  store('sg.pending',pendingOrder);
  store('sg.cart',cart);
  badge();
}
function photo(p) {
  if (p.hasImage) return '<img class="product-photo" src="/media/'+p.id+'" alt="'+escape(p.name)+'" loading="lazy">';
  if (!Number.isInteger(p.tile)) return '<span class="product-photo" aria-hidden="true"></span>';
  const x = (p.tile % 4)*100/3, y = Math.floor(p.tile / 4)*50;
  return '<span class="product-photo atlas" role="img" aria-label="'+escape(p.name)+'" style="--tile-x:'+x+'%;--tile-y:'+y+'%"></span>';
}
const wrap = content => '<div class="shell page">'+content+'</div>';
const empty = (message,link='') => '<div class="box empty"><p>'+message+'</p>'+link+'</div>';
const catalogLink = '<a class="button" href="#catalog">Katalogga o‘tish</a>';
const optionList = (options,selected,indexed=false) => options.map((option,index) => '<option value="'+escape(indexed ? index : option)+'"'+((indexed ? index : option) === selected ? ' selected' : '')+'>'+escape(option)+'</option>').join('');
const rowsTotal = lines => lines.reduce((sum,line) => sum + line.price * line.quantity - (line.discount ?? 0),0);

function card(p) {
  const saved = favorites.has(p.id);
  return '<article class="card"><div class="cover"><a href="#product/'+p.id+'" aria-label="'+escape(p.name)+'">'+photo(p)+'</a><button type="button" class="icon-button" data-fav="'+p.id+'" aria-label="Sevimlilar" aria-pressed="'+saved+'">'+(saved?'♥':'♡')+'</button><button type="button" class="icon-button quick" data-quick="'+p.id+'" aria-label="'+escape(p.name)+' mahsulotini savatga qo‘shish">+</button></div><div class="card-body"><small>'+escape(p.seller)+'</small><h3><a href="#product/'+p.id+'">'+escape(p.name)+'</a></h3><strong class="price">'+money(p.price)+'</strong></div></article>';
}
function grid(list) {
  return list.length ? '<div class="grid">'+list.map(card).join('')+'</div>' : empty('Mahsulot topilmadi.');
}
function categoryBar(home=false) {
  return '<div class="category-row" aria-label="Mahsulot toifalari">'+[['',home?'Ommabop':'Barchasi'],...Object.entries(categories)].map(([key,name])=>'<button type="button" class="category" data-category="'+escape(key)+'" aria-pressed="'+(home ? !key : key===category)+'">'+escape(name)+'</button>').join('')+'</div>';
}
function home() {
  return '<section class="shell hero"><div class="hero-content"><h1>Har lahzaga shirin sovg‘a</h1><p>Tortlar, shirinliklar va guldastalarni tanlang. Biz ularni Toshkent bo‘ylab yetkazamiz.</p><a class="button" href="#catalog">Katalogni ko‘rish <span aria-hidden="true">↗</span></a></div><img class="hero-image" src="/assets/images/hero.png" alt="Malinali qizil baxmal tort va uning kesimi" fetchpriority="high"></section><div class="shell browse">'+categoryBar(true)+'</div><section class="shell section"><div class="section-title"><h2>Ommabop mahsulotlar</h2><a href="#catalog">Barcha mahsulotlar</a></div>'+grid(catalog.slice(0,8))+'</section>';
}
function filteredCatalog() {
  const query = search.trim().toLocaleLowerCase('uz');
  const result = catalog.filter(p => (!category || p.category === category) && (p.name+' '+p.description+' '+p.seller).toLocaleLowerCase('uz').includes(query));
  if (sort) result.sort((a,b) => sort==='low' ? a.price-b.price : b.price-a.price);
  return grid(result);
}
function catalogPage() {
  return wrap('<h1>Katalog</h1>'+categoryBar()+'<div class="catalog-tools"><input id="catalog-search" type="search" aria-label="Mahsulot qidirish" placeholder="Tort, shirinlik yoki sotuvchini qidiring" value="'+escape(search)+'"><select id="catalog-sort" aria-label="Narx bo‘yicha saralash"><option value="">Saralash</option><option value="low"'+(sort==='low'?' selected':'')+'>Arzonroq</option><option value="high"'+(sort==='high'?' selected':'')+'>Qimmatroq</option></select></div><div id="catalog-results">'+filteredCatalog()+'</div>');
}
function unit(p,options) {
  return cakeCategories.includes(p.category) ? (options.size ? Math.round(p.price*[1,1.6,2.2][options.size]/1000)*1000 : p.price) : Math.round(p.price*(options.premium?1.25:1));
}
function productOptions(form) {
  const value = new FormData(form);
  return {...defaults(),...Object.fromEntries(value),size:Number(value.get('size') ?? 0),portions:Number(value.get('portions') ?? 0),premium:value.get('premium')==='true'};
}
function describe(p, o) {
  const parts = cakeCategories.includes(p.category) ? [cakeSizes[o.size],portions[o.portions],o.flavor,o.color,o.design] : [o.premium?'Premium':'Standart'];
  return [...parts,o.text,o.note].filter(Boolean).join(' · ');
}
function productPage(p) {
  if (!p) return wrap(empty('Mahsulot topilmadi.',catalogLink));
  const cake = cakeCategories.includes(p.category);
  const select = (label,name,values,indexed=false) => '<label>'+label+'<select name="'+name+'">'+optionList(values,indexed?0:values[0],indexed)+'</select></label>';
  const options = cake ? select('O‘lcham','size',cakeSizes,true)+select('Porsiya','portions',portions,true)+select('Ta’m','flavor',flavors)+select('Rang','color',colors)+select('Bezak','design',designs) : '<label>Variant<select name="premium"><option value="false">Standart</option><option value="true">Premium (+25%)</option></select></label>';
  return wrap('<div class="details">'+photo(p)+'<div><a class="muted" href="#catalog">Katalog</a><h1>'+escape(p.name)+'</h1><p class="muted">Sotuvchi · '+escape(p.seller)+'</p><p>'+escape(p.description)+'</p><strong class="price" id="item-price">'+money(p.price)+'</strong><form id="product-form" data-product="'+p.id+'" class="form-grid">'+options+'<label>Miqdor<input name="quantity" type="number" min="1" max="99" value="1" required></label><label>'+(cake?'Tortdagi yozuv':'Tabrik kartasi matni')+'<input name="text" maxlength="80"></label><label class="full">Qo‘shimcha istaklar<textarea name="note" maxlength="240"></textarea></label><div class="row full"><button class="button">Savatga qo‘shish</button><button type="button" class="icon-button" data-fav="'+p.id+'" aria-label="Sevimlilar" aria-pressed="'+favorites.has(p.id)+'">'+(favorites.has(p.id)?'♥':'♡')+'</button></div></form></div></div>');
}
function addToCart(id,quantity,options) {
  const line = cart.find(item => item.id===id && JSON.stringify(item.options)===JSON.stringify(options));
  if (line) line.quantity = Math.min(99,line.quantity+quantity);
  else {
    if (cart.length >= 50) { notify('Savatga 50 tagacha mahsulot qatori qo‘shish mumkin.'); return; }
    cart.push({id,quantity,options});
  }
  putCart();
  notify('Savatga qo‘shildi');
}
function pricing() {
  const subtotal = cart.reduce((sum,item) => sum + (byId(item.id)?unit(byId(item.id),item.options)*item.quantity:0),0);
  return {subtotal,delivery:subtotal && subtotal<500000?30000:0};
}
function priceSummary(promo='') {
  const {subtotal,delivery}=pricing();
  const discount = promo.trim().toUpperCase()==='SWEET15' ? Math.round(subtotal*.15) : 0;
  return '<div class="total-row"><span>Mahsulotlar</span><b>'+money(subtotal)+'</b></div><div class="total-row"><span>Yetkazish</span><b>'+(delivery?money(delivery):'Bepul')+'</b></div>'+(discount?'<div class="total-row"><span>SWEET15</span><b>−'+money(discount)+'</b></div>':'')+'<div class="total-row grand"><span>Jami</span><b>'+money(subtotal+delivery-discount)+'</b></div>';
}
function cartPage() {
  if (!cart.length) return wrap('<h1>Savat</h1>'+empty('Savatingiz bo‘sh.',catalogLink));
  const lines = cart.map((item,index) => {
    const p = byId(item.id);
    const remove = '<button class="text-button" data-remove="'+index+'">Olib tashlash</button>';
    if (!p) return '<div class="box row"><p>Bu mahsulot hozir sotuvda yo‘q.</p>'+remove+'</div>';
    return '<article class="box line">'+photo(p)+'<div><h3><a href="#product/'+p.id+'">'+escape(p.name)+'</a></h3><small>'+escape(p.seller)+' · '+escape(describe(p,item.options))+'</small><div class="row"><div class="quantity"><button data-minus="'+index+'" aria-label="Kamaytirish">−</button><span>'+item.quantity+'</span><button data-plus="'+index+'" aria-label="Ko‘paytirish">+</button></div>'+remove+'</div></div><b>'+money(unit(p,item.options)*item.quantity)+'</b></article>';
  }).join('');
  return wrap('<h1>Savat</h1><div class="split"><div class="stack">'+lines+'</div><div class="box"><h2>Buyurtma hisobi</h2>'+priceSummary()+(cart.every(item=>byId(item.id))?'<a class="button" href="#checkout">Rasmiylashtirish</a>':'<p class="muted">Sotuvda bo‘lmagan mahsulotlarni savatdan olib tashlang.</p>')+'</div></div>');
}
function checkout() {
  if (!cart.length || cart.some(item=>!byId(item.id))) return cartPage();
  const date = new Date(today+'T00:00:00Z');
  if (cart.some(item=>cakeCategories.includes(byId(item.id).category))) date.setUTCDate(date.getUTCDate()+1);
  return wrap('<h1>Buyurtma berish</h1><div class="split"><form id="checkout" class="box form-grid"><label>Ism va familiya<input name="name" autocomplete="name" minlength="3" maxlength="100" required></label><label>Telefon<input type="tel" name="phone" autocomplete="tel" placeholder="+998 90 123 45 67" required></label><label class="full">Yetkazish manzili<input name="address" autocomplete="street-address" minlength="6" maxlength="260" required></label><label>Sana<input type="date" name="date" min="'+date.toISOString().slice(0,10)+'" required></label><label>Vaqt<select name="time">'+optionList(times,times[0])+'</select></label><label>To‘lov usuli<select name="payment">'+optionList(payments,payments[0])+'</select></label><label>Promokod<input name="promo" maxlength="30" placeholder="SWEET15"></label><label class="full">Buyurtma uchun izoh<textarea name="note" maxlength="500"></textarea></label><p class="form-error full" role="alert"></p><button class="button full">Buyurtmani tasdiqlash</button></form><div class="box"><h2>Buyurtma hisobi</h2><div id="checkout-summary">'+priceSummary()+'</div><p class="muted">Tortlarni eng erta ertangi kunga buyurtma qilish mumkin.</p></div></div>');
}
function lineList(lines) {
  return lines.map(line=>'<div class="total-row"><div><b>'+escape(line.name)+' × '+line.quantity+'</b><br><small>'+escape(line.options)+'</small></div><span>'+money(line.price*line.quantity-line.discount)+'</span></div>').join('');
}
function receiptView(order) {
  return '<article class="box stack"><div class="total-row"><b>'+orderNumber(order.id)+'</b><small>'+dateTime(order.created)+'</small></div><p>Yetkazish · '+escape(order.date)+' · '+escape(order.time)+'</p>'+order.groups.map(group=>'<section><h3>'+escape(group.seller)+'</h3><small>'+statuses[group.status]+'</small>'+lineList(group.lines)+'</section>').join('')+'<div class="total-row"><span>Yetkazish</span><span>'+(order.delivery?money(order.delivery):'Bepul')+'</span></div>'+(order.discount?'<small>Mahsulotlarga qo‘llangan chegirma · '+money(order.discount)+'</small>':'')+'<div class="total-row grand"><span>Jami</span><b>'+money(order.total)+'</b></div></article>';
}
async function ordersPage() {
  if (!receipts.length) return wrap('<h1>Buyurtmalarim</h1>'+empty('Bu brauzerda buyurtmalar hali yo‘q.',catalogLink));
  const results = await Promise.allSettled(receipts.map(token=>api('receipt',{token})));
  return wrap('<h1>Buyurtmalarim</h1><div class="stack narrow">'+results.map(result=>result.status==='fulfilled'?receiptView(result.value):empty('Buyurtma holati yuklanmadi.')).join('')+'</div>');
}
function login() {
  return wrap('<div class="narrow"><h1>Panelga kirish</h1><form class="box stack" id="login"><label>Login<input name="username" autocomplete="username" required></label><label>Parol<input name="password" type="password" autocomplete="current-password" required></label><p class="form-error" role="alert"></p><button class="button">Kirish</button></form></div>');
}
function panelOrders(groups) {
  return groups.map(group=>'<article class="box stack"><div class="panel-title"><div><h3>'+orderNumber(group.order_id)+' · '+escape(group.seller)+'</h3><small>'+dateTime(group.created)+'</small></div><label>Holat<select data-status="'+group.id+'">'+optionList(statuses,group.status,true)+'</select></label></div><div>'+lineList(group.lines)+'</div><p><b>'+escape(group.name)+'</b> · '+escape(group.phone)+'<br>'+escape(group.address)+' · '+escape(group.date)+' · '+escape(group.time)+'<br>'+escape(group.payment)+(group.note?'<br>'+escape(group.note):'')+'</p><div class="total-row grand"><span>Mahsulotlar summasi</span><b>'+money(rowsTotal(group.lines))+'</b></div></article>').join('') || empty('Buyurtmalar hali yo‘q.');
}
function productEditor(p) {
  return '<form id="seller-product" class="box form-grid" data-id="'+(p?.id ?? '')+'"><h2 class="full">'+(p?'Mahsulotni tahrirlash':'Yangi mahsulot')+'</h2><label>Nomi<input name="name" maxlength="100" value="'+escape(p?.name)+'" required></label><label>Toifa<select name="category">'+Object.entries(categories).map(([id,name])=>'<option value="'+escape(id)+'"'+(id===p?.category?' selected':'')+'>'+escape(name)+'</option>').join('')+'</select></label><label>Narxi (so‘m)<input name="price" type="number" min="1000" max="100000000" value="'+escape(p?.price)+'" required></label><label>Rasm (2 MB gacha)<input type="file" name="image" accept="image/png,image/jpeg,image/webp"'+(p?'':' required')+'></label><label class="full">Ta’rif<textarea name="description" maxlength="600" required>'+escape(p?.description)+'</textarea></label><label class="check full"><input type="checkbox" name="active"'+(p?.active===0?'':' checked')+'> Sotuvda</label><p class="form-error full" role="alert"></p><div class="row full"><button class="button">Saqlash</button><button type="button" class="button secondary" data-close-editor>Yopish</button></div></form>';
}
function table(head,rows) {
  return '<div class="box table-wrap"><table><thead><tr>'+head.map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function panelProducts(data,admin) {
  const rows = data.products.map(p=>[escape(p.name),escape(p.seller),money(p.price),p.active?'Sotuvda':'Yashirilgan',admin?'':'<button class="text-button" data-edit="'+p.id+'">Tahrirlash</button>']);
  return '<div class="stack">'+(!admin ? (editing!==null ? productEditor(data.products.find(p=>p.id===editing)) : '<div><button class="button" data-edit="0">Mahsulot qo‘shish</button></div>'):'')+(rows.length?table(['Mahsulot','Sotuvchi','Narx','Holat',''],rows):empty('Mahsulotlar hali yo‘q.'))+'</div>';
}
function panelSellers(data) {
  const rows = data.sellers.map(seller=>[escape(seller.name),escape(seller.username ?? 'Ichki do‘kon'),dateTime(seller.last_login),seller.delivered,money(seller.sales)]);
  return '<div class="stack"><h2>Sotuvchilar</h2>'+table(['Sotuvchi','Login','Oxirgi kirish','Yetkazilgan','Sotuv summasi'],rows)+'<div class="split"><details class="box"><summary>Kirish tarixi ('+data.activity.length+')</summary><div class="panel-list">'+data.activity.map(item=>'<div class="total-row"><span>'+escape(item.name)+'</span><span>'+dateTime(item.at)+'</span></div>').join('')+'</div></details><form id="new-seller" class="box stack"><h2>Sotuvchi qo‘shish</h2><label>Do‘kon nomi<input name="name" maxlength="80" required></label><label>Login<input name="username" pattern="[A-Za-z0-9._\\-]{3,50}" minlength="3" maxlength="50" required></label><label>Boshlang‘ich parol<input name="password" type="password" minlength="12" maxlength="128" required></label><p class="form-error" role="alert"></p><button class="button">Sotuvchi hisobini yaratish</button></form></div></div>';
}
function panelPage() {
  if (!user) return login();
  if (!panel) return wrap(empty('Panel yuklanmoqda…'));
  const admin = user.role==='admin';
  const tabs = [['orders','Buyurtmalar'],['products','Mahsulotlar'],...(admin?[['sellers','Sotuvchilar']]:[])];
  const orders = new Set(panel.groups.map(group=>group.order_id)).size;
  const delivered = panel.groups.filter(group=>group.status===3);
  const sales = delivered.reduce((sum,group)=>sum+rowsTotal(group.lines),0);
  const content = tab==='products'?panelProducts(panel,admin):tab==='sellers'&&admin?panelSellers(panel):'<div id="panel-orders" class="stack">'+panelOrders(panel.groups)+'</div>';
  return wrap('<div class="panel-title"><div><p class="muted">'+escape(user.name)+'</p><h1>'+(admin?'Admin paneli':'Sotuvchi paneli')+'</h1></div><button class="button secondary" data-logout>Chiqish</button></div><div id="panel-metrics">'+metrics(orders,delivered.length,sales)+'</div><div class="category-row">'+tabs.map(([key,name])=>'<button class="category" data-panel-tab="'+key+'" aria-pressed="'+(tab===key)+'">'+name+'</button>').join('')+'<button class="text-button" data-refresh>Yangilash</button></div>'+content);
}
function metrics(count,delivered,sales) {
  return '<div class="metrics"><div class="box">Buyurtmalar<strong>'+count+'</strong></div><div class="box">Yetkazilgan sotuvchi buyurtmalari<strong>'+delivered+'</strong></div><div class="box">Yetkazilgan mahsulotlar summasi<strong>'+money(sales)+'</strong></div></div>';
}
async function render(keep=false) {
  const version = ++renderCounter;
  const [page,id] = route();
  try {
    let content;
    if (page==='catalog') content=catalogPage();
    else if (page==='product') content=productPage(byId(Number(id)));
    else if (page==='cart') content=cartPage();
    else if (page==='checkout') content=checkout();
    else if (page==='orders') content=await ordersPage();
    else if (page==='favorites') content=wrap('<h1>Sevimlilar</h1>'+grid(catalog.filter(p=>favorites.has(p.id))));
    else if (page==='offers') content=wrap('<h1>Aksiyalar</h1><div class="box offer prose"><h2>Birinchi buyurtmaga 15%</h2><p>Buyurtma berishda <strong>SWEET15</strong> promokodini kiriting. Chegirma mahsulotlar summasiga qo‘llanadi.</p><a class="button" href="#catalog">Mahsulot tanlash</a></div>');
    else if (page==='about' || page==='contact') content=wrap('<h1>Biz haqimizda</h1><div class="prose"><p>SweetGift — Toshkentdagi qandolatchilar va sovg‘a tayyorlovchilarni bir joyga jamlagan do‘kon. Har bir mahsulot kartasida uni tayyorlaydigan sotuvchi ko‘rsatiladi.</p><p>Buyurtmani rasmiylashtirishda yetkazish sanasi va vaqtini tanlaysiz. Buyurtma holatini «Buyurtmalarim» sahifasidan kuzatishingiz mumkin.</p></div>');
    else if (page==='panel' || page==='admin' || page==='account') {
      if (user && !panel) panel=await api('panel');
      content=panelPage();
    } else content=home();
    if (version!==renderCounter) return;
    app.innerHTML=content;
    badge();
    for (const link of document.querySelectorAll('.main-nav a')) {
      if (link.hash==='#'+page) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    if (!keep) window.scrollTo(0,0);
  } catch (error) {
    if (version!==renderCounter) return;
    if (error.status===401) { user=null; panel=null; app.innerHTML=login(); }
    else app.innerHTML=wrap(empty(escape(error.message)));
  }
}
function fileData(file) {
  if (file.size>2_000_000) throw new Error('Rasm hajmi 2 MB dan oshmasligi kerak.');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('Rasmni o‘qib bo‘lmadi.'));
    reader.readAsDataURL(file);
  });
}
app.addEventListener('submit',async event=>{
  const form=event.target;
  event.preventDefault();
  if (form.id==='product-form') {
    const options=productOptions(form), quantity=Number(options.quantity);
    delete options.quantity;
    addToCart(Number(form.dataset.product),quantity,options);
    return;
  }
  const button=form.querySelector('button:not([type=button])');
  const errorBox=form.querySelector('.form-error');
  if (!button || button.disabled) return;
  const data=Object.fromEntries(new FormData(form));
  button.disabled=true;
  if(errorBox) errorBox.textContent='';
  try {
    if (form.id==='checkout') {
      if (!pendingOrder) {
        pendingOrder=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
        store('sg.pending',pendingOrder);
      }
      const token=pendingOrder;
      const items=cart.map(item=>({...item,expectedPrice:unit(byId(item.id),item.options)}));
      const order=await api('orders',{...data,token,items});
      if (!receipts.includes(token)) receipts.unshift(token);
      store('sg.receipts',receipts);
      cart=[];
      putCart();
      notify(orderNumber(order.id)+' buyurtmasi qabul qilindi');
      showRoute('orders');
    } else if (form.id==='login') {
      ({user}=await api('login',data));
      tab='orders';
      panel=null;
      await render(true);
    } else if (form.id==='seller-product') {
      data.image=data.image.size?await fileData(data.image):null;
      data.active=Boolean(data.active);
      await api('products'+(form.dataset.id?'/'+form.dataset.id:''),data);
      editing=null;
      panel=null;
      await loadCatalog();
      await render(true);
      notify('Mahsulot saqlandi');
    } else if (form.id==='new-seller') {
      await api('sellers',data);
      panel=null;
      await render(true);
      notify('Sotuvchi hisobi yaratildi');
    }
  } catch (error) {
    if (form.id==='checkout' && error.status===409) {
      try { await loadCatalog(); showRoute('cart'); notify(error.message); }
      catch { if (errorBox) errorBox.textContent=error.message; }
    } else if (errorBox) errorBox.textContent=error.message;
  } finally {
    button.disabled=false;
  }
});
app.addEventListener('click',async event=>{
  const control=event.target.closest('button');
  if (!control) return;
  const data=control.dataset;
  try {
    if (data.category!==undefined) {
      category=data.category;
      if (route()[0]==='catalog') render(true);
      else { search=''; showRoute('catalog'); }
    } else if (data.quick) {
      addToCart(Number(data.quick),1,defaults());
    } else if (data.fav) {
      const id=Number(data.fav);
      if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
      store('sg.favorites',[...favorites]);
      if (route()[0]==='favorites') render(true);
      else { control.setAttribute('aria-pressed',favorites.has(id)); control.textContent=favorites.has(id)?'♥':'♡'; }
    } else if (data.remove!==undefined || data.plus!==undefined || data.minus!==undefined) {
      if (data.remove!==undefined) cart.splice(Number(data.remove),1);
      else {
        const id=Number(data.plus ?? data.minus);
        cart[id].quantity=Math.max(1,Math.min(99,cart[id].quantity+(data.plus!==undefined?1:-1)));
      }
      putCart();
      render(true);
    } else if (data.panelTab) {
      tab=data.panelTab;
      editing=null;
      panel=null;
      await render(true);
    } else if (data.edit!==undefined || data.closeEditor!==undefined) {
      editing=data.edit!==undefined?Number(data.edit):null;
      await render(true);
    } else if (data.refresh!==undefined) {
      panel=null;
      await render(true);
    } else if (data.logout!==undefined) {
      await api('logout',{});
      user=null;
      panel=null;
      await render(true);
    }
  } catch(error) { notify(error.message); }
});
app.addEventListener('input',event=>{
  const input=event.target;
  if (input.id==='catalog-search') {
    search=input.value;
    document.querySelector('#catalog-results').innerHTML=filteredCatalog();
  }
  if (input.form?.id==='product-form') {
    const p=byId(Number(input.form.dataset.product));
    const options=productOptions(input.form);
    document.querySelector('#item-price').textContent=money(unit(p,options)*(Number(options.quantity)||1));
  }
  if (input.form?.id==='checkout' && input.name==='promo') document.querySelector('#checkout-summary').innerHTML=priceSummary(input.value);
});
app.addEventListener('change',async event=>{
  const input=event.target;
  if (input.id==='catalog-sort') {
    sort=input.value;
    document.querySelector('#catalog-results').innerHTML=filteredCatalog();
  }
  if (!input.dataset.status) return;
  panelBusy=true;
  input.disabled=true;
  try {
    await api('groups/'+input.dataset.status,{status:Number(input.value)});
    panel=null;
    await render(true);
    notify('Holat yangilandi');
  } catch(error) {
    notify(error.message);
    const original=panel?.groups.find(group=>group.id===Number(input.dataset.status));
    if (original) input.value=original.status;
  } finally {
    panelBusy=false;
    input.disabled=false;
  }
});
window.addEventListener('hashchange',async ()=>{
  panel=null;
  if (route()[0]==='catalog') {
    try { await loadCatalog(); }
    catch (error) { notify(error.message); }
    if (route()[0]!=='catalog') return;
  }
  render();
});
setInterval(async ()=>{
  const before=document.querySelector('#panel-orders');
  if (!before || !user || document.hidden || panelBusy || before.contains(document.activeElement)) return;
  try {
    const data=await api('panel');
    if (document.querySelector('#panel-orders')!==before || panelBusy || before.contains(document.activeElement)) return;
    if (JSON.stringify(panel?.groups)!==JSON.stringify(data.groups)) {
      panel=data;
      before.innerHTML=panelOrders(data.groups);
      const delivered=data.groups.filter(group=>group.status===3);
      document.querySelector('#panel-metrics').innerHTML=metrics(new Set(data.groups.map(group=>group.order_id)).size,delivered.length,delivered.reduce((sum,group)=>sum+rowsTotal(group.lines),0));
    }
  } catch { /* Keep the current view available during connection loss. */ }
},5000);

if (location.protocol==='file:') {
  app.innerHTML=wrap('<h1>SweetGift</h1><p>Serverni <code>node server.js</code> bilan ishga tushiring va <a href="http://127.0.0.1:3000">SweetGift’ni oching</a>.</p>');
} else {
  Promise.all([loadCatalog(),api('session')]).then(([,session])=>{
    user=session.user;
    return render();
  }).catch(error=>{ app.innerHTML=wrap(empty(escape(error.message))); });
}
