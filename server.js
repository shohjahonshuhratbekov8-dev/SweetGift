'use strict';

const { createServer } = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { randomBytes, createHash, scryptSync, timingSafeEqual } = require('node:crypto');
const { readFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { categories, products } = require('./js/products');

const stages = ['Qabul qilindi', 'Tayyorlanmoqda', 'Yo‘lda', 'Yetkazildi', 'Bekor qilindi'];
const flavors = ['Vanil', 'Shokolad', 'Qulupnay', 'Pista', 'Karamel'];
const designs = ['Klassik', 'Gullar bilan', 'Mevalar bilan', 'Minimal'];
const colors = ['Asosiy', 'Pushti', 'Oq', 'Krem', 'Yashil'];
const portions = ['8–10 kishi', '14–16 kishi', '22–25 kishi'];
const sizes = ['1 kg', '2 kg', '3 kg'];
const times = ['09:00 – 12:00', '12:00 – 15:00', '15:00 – 18:00', '18:00 – 22:00'];
const paymentMethods = ['Yetkazilganda naqd', 'Operator bilan kelishish'];
const isoToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date());
const secret = () => randomBytes(32).toString('hex');
const hash = value => createHash('sha256').update(value).digest('hex');
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const username = value => clean(value, 50).toLowerCase();
const now = () => new Date().toISOString();

function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function passwordHash(password, salt = secret()) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

function readDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT UNIQUE, password TEXT, name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','seller')), last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL REFERENCES users(id), at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL REFERENCES users(id),
      category TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, description TEXT NOT NULL,
      tile INTEGER, image BLOB, mime TEXT, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, receipt TEXT NOT NULL UNIQUE, created TEXT NOT NULL,
      name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, date TEXT NOT NULL,
      time TEXT NOT NULL, note TEXT NOT NULL, payment TEXT NOT NULL, delivery INTEGER NOT NULL,
      discount INTEGER NOT NULL, total INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seller_orders (
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
      seller_id INTEGER NOT NULL REFERENCES users(id), status INTEGER NOT NULL DEFAULT 0,
      UNIQUE(order_id, seller_id)
    );
    CREATE TABLE IF NOT EXISTS order_lines (
      id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES seller_orders(id), name TEXT NOT NULL,
      quantity INTEGER NOT NULL, price INTEGER NOT NULL, discount INTEGER NOT NULL, options TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS seller_orders_owner ON seller_orders(seller_id, id);
    CREATE INDEX IF NOT EXISTS order_phone ON orders(phone);
    CREATE INDEX IF NOT EXISTS order_lines_group ON order_lines(group_id);
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare("SELECT id FROM users WHERE role='seller' AND username IS NULL").get()) {
      const shop = db.prepare("INSERT INTO users(name,role) VALUES ('SweetGift','seller')").run().lastInsertRowid;
      const insert = db.prepare('INSERT INTO products(id,seller_id,category,name,price,description,tile) VALUES(?,?,?,?,?,?,?)');
      for (const p of products) insert.run(p.id, shop, p.category, p.name, p.price, p.description, p.id - 1);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return db;
}

function createAccount(db, fields, role) {
  const login = username(fields.username);
  const name = clean(fields.name, 80);
  const password = fields.password;
  if (!/^[a-z0-9._-]{3,50}$/.test(login) || !name || typeof password !== 'string' || password.length < 12 || password.length > 128) {
    invalid('Ism, kamida 3 belgili login va 12–128 belgili parol kiriting.');
  }
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(login)) invalid('Bu login band.', 409);
  db.prepare('INSERT INTO users(username,password,name,role) VALUES(?,?,?,?)').run(login, passwordHash(password), name, role);
}

async function body(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) invalid('JSON ma’lumot yuboring.', 415);
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 3_000_000) {
      request.resume();
      invalid('Yuborilgan fayl juda katta.', 413);
    }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    invalid('So‘rov ma’lumotlari xato.');
  }
}

function picture(value) {
  if (!value) return [null, null];
  const match = typeof value === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([\w+/=]+)$/.exec(value);
  if (!match) invalid('JPG, PNG yoki WebP rasmini yuklang.');
  const [, mime, encoded] = match;
  const image = Buffer.from(encoded, 'base64');
  const valid = mime === 'image/jpeg' ? image.subarray(0, 3).equals(Buffer.from([255,216,255]))
    : mime === 'image/png' ? image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP';
  if (!valid || image.length > 2_000_000) invalid('Rasm 2 MB gacha bo‘lishi va haqiqiy rasm formatida saqlanishi kerak.');
  return [image, mime];
}

const publicProducts = `SELECT p.id,p.category,p.name,p.price,p.description,p.tile,p.active,
  p.mime IS NOT NULL AS hasImage,u.name AS seller FROM products p JOIN users u ON u.id=p.seller_id`;

function storeProduct(db, user, data, id) {
  const name = clean(data.name, 100), description = clean(data.description, 600);
  const price = Number(data.price), category = data.category;
  if (!name || !description || !Object.hasOwn(categories, category) || !Number.isSafeInteger(price) || price < 1000 || price > 100_000_000) invalid('Nomi, ta’rifi, toifasi va narxini tekshiring.');
  const [image, mime] = picture(data.image);
  if (id) {
    const current = db.prepare('SELECT * FROM products WHERE id=? AND seller_id=?').get(id, user.id);
    if (!current) invalid('Mahsulot topilmadi.', 404);
    db.prepare('UPDATE products SET category=?,name=?,price=?,description=?,image=?,mime=?,active=? WHERE id=?')
      .run(category, name, price, description, image ?? current.image, mime ?? current.mime, Number(data.active !== false), id);
  } else {
    if (!image) invalid('Mahsulot rasmini yuklang.');
    db.prepare('INSERT INTO products(seller_id,category,name,price,description,image,mime,active) VALUES(?,?,?,?,?,?,?,?)')
      .run(user.id, category, name, price, description, image, mime, Number(data.active !== false));
  }
}

function orderGroups(db, user) {
  const own = user.role === 'seller';
  const groups = db.prepare(`
    SELECT g.id,g.order_id,g.status,u.name AS seller,o.created,o.name,o.phone,o.address,o.date,o.time,o.note,o.payment
    FROM seller_orders g JOIN orders o ON o.id=g.order_id JOIN users u ON u.id=g.seller_id
    ${own ? 'WHERE g.seller_id=?' : ''} ORDER BY g.id DESC`).all(...(own ? [user.id] : []));
  return groups.map(group => ({
    ...group, lines: db.prepare('SELECT name,quantity,price,discount,options FROM order_lines WHERE group_id=?').all(group.id)
  }));
}

function receipt(db, token) {
  if (!/^[a-f0-9]{64}$/.test(token)) invalid('Buyurtma topilmadi.', 404);
  const order = db.prepare('SELECT id,created,date,time,delivery,discount,total FROM orders WHERE receipt=?').get(hash(token));
  if (!order) invalid('Buyurtma topilmadi.', 404);
  order.groups = db.prepare(`SELECT g.id,g.status,u.name AS seller FROM seller_orders g
    JOIN users u ON u.id=g.seller_id WHERE g.order_id=?`).all(order.id);
  for (const group of order.groups) {
    group.lines = db.prepare('SELECT name,quantity,price,discount,options FROM order_lines WHERE group_id=?').all(group.id);
  }
  return order;
}

function createOrder(db, data) {
  const token = data.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) invalid('Buyurtma raqamini yaratib bo‘lmadi.');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('SELECT 1 FROM orders WHERE receipt=?').get(hash(token))) {
      const existing = receipt(db, token);
      db.exec('COMMIT');
      return existing;
    }
    const name = clean(data.name, 100), phone = clean(data.phone, 30).replace(/\D/g, '');
    const address = clean(data.address, 260), date = data.date, time = data.time, payment = data.payment;
    const note = clean(data.note, 500);
    if (name.length < 3 || !/^\d{9,12}$/.test(phone) || address.length < 6 || !paymentMethods.includes(payment) || !times.includes(time)) invalid('Aloqa, manzil va yetkazib berish ma’lumotlarini tekshiring.');
    if (!Array.isArray(data.items) || !data.items.length || data.items.length > 50) invalid('Savatdagi mahsulotlarni tekshiring.');
    const lookup = db.prepare('SELECT id,name,category,seller_id,price FROM products WHERE active=1 AND id=?');
    let hasCake = false;
    const lines = data.items.map(item => {
      if (!item || !Number.isSafeInteger(item.id) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) invalid('Mahsulot yoki miqdor xato.');
      const p = lookup.get(item.id);
      if (!p) invalid('Savatdagi mahsulotlardan biri endi sotuvda yo‘q.', 409);
      const cake = ['tug','toy','maxsus'].includes(p.category);
      hasCake ||= cake;
      const choice = item.options ?? {};
      const size = [0,1,2].includes(choice.size) ? choice.size : 0;
      const variant = choice.premium === true;
      const price = cake ? (size ? Math.round(p.price * [1,1.6,2.2][size] / 1000) * 1000 : p.price) : Math.round(p.price * (variant ? 1.25 : 1));
      if (item.expectedPrice !== price) invalid('Mahsulot narxi o‘zgargan. Savatni tekshirib, buyurtmani qayta yuboring.',409);
      const options = cake ? [sizes[size], portions[choice.portions] ?? portions[0], flavors.includes(choice.flavor) ? choice.flavor : flavors[0], colors.includes(choice.color) ? choice.color : colors[0], designs.includes(choice.design) ? choice.design : designs[0]] : [variant ? 'Premium' : 'Standart'];
      options.push(clean(choice.text, 80), clean(choice.note, 240));
      return { name:p.name, seller:p.seller_id, quantity:item.quantity, price, options:options.filter(Boolean).join(' · ') };
    });
    const today = isoToday(), earliest = new Date(today + 'T00:00:00Z');
    if (hasCake) earliest.setUTCDate(earliest.getUTCDate() + 1);
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date || date < earliest.toISOString().slice(0,10)) invalid('Yetkazib berish uchun mavjud sanani tanlang.');
    const subtotal = lines.reduce((sum,line) => sum + line.price * line.quantity, 0);
    const delivery = subtotal < 500000 ? 30000 : 0;
    const promo = clean(data.promo, 30).toUpperCase();
    if (promo && promo !== 'SWEET15') invalid('Promokod topilmadi.');
    if (promo && db.prepare('SELECT 1 FROM orders WHERE phone=?').get(phone.slice(-9))) invalid('SWEET15 telefon raqami bo‘yicha faqat birinchi buyurtmada ishlaydi.');
    const discount = promo ? Math.round(subtotal * 0.15) : 0;
    const created = db.prepare('INSERT INTO orders(receipt,created,name,phone,address,date,time,note,payment,delivery,discount,total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(hash(token), now(), name, phone.slice(-9), address, date, time, note, payment, delivery, discount, subtotal + delivery - discount);
    const groups = new Map();
    let cumulative = 0, allocated = 0;
    for (const line of lines) {
      if (!groups.has(line.seller)) groups.set(line.seller, db.prepare('INSERT INTO seller_orders(order_id,seller_id) VALUES(?,?)').run(created.lastInsertRowid,line.seller).lastInsertRowid);
      cumulative += line.price * line.quantity;
      const newAllocation = promo ? Math.round(cumulative * 0.15) : 0;
      db.prepare('INSERT INTO order_lines(group_id,name,quantity,price,discount,options) VALUES(?,?,?,?,?,?)')
        .run(groups.get(line.seller), line.name, line.quantity, line.price, newAllocation - allocated, line.options);
      allocated = newAllocation;
    }
    const result = receipt(db, token);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const staticFiles = new Map([
  ['/', ['sweetgift.html','text/html; charset=utf-8']],
  ['/sweetgift.html', ['sweetgift.html','text/html; charset=utf-8']],
  ['/css/style.css', ['css/style.css','text/css; charset=utf-8']],
  ['/js/app.js', ['js/app.js','text/javascript; charset=utf-8']],
  ['/assets/images/products.png', ['assets/images/products.png','image/png']],
  ['/assets/images/hero.png', ['assets/images/hero.png','image/png']]
]);

function makeServer(db, secureCookies = false) {
  const attempts = new Map();
  const dummy = passwordHash(secret());
  const cookie = (token, age) => `sg_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secureCookies ? '; Secure' : ''}`;
  return createServer(async (request, response) => {
    const reply = (data, status = 200) => response.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(data));
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      const method = request.method;
      if (method === 'GET' && staticFiles.has(path)) {
        const [file,mime] = staticFiles.get(path);
        response.writeHead(200, {'Content-Type':mime}).end(readFileSync(join(__dirname,file)));
        return;
      }
      const media = /^\/media\/(\d+)$/.exec(path);
      if (media && method === 'GET') {
        const row = db.prepare('SELECT image,mime FROM products WHERE id=? AND active=1').get(Number(media[1]));
        if (!row?.image) invalid('Rasm topilmadi.',404);
        response.writeHead(200,{'Content-Type':row.mime,'Cache-Control':'no-cache'}).end(row.image);
        return;
      }
      if (!path.startsWith('/api/')) invalid('Sahifa topilmadi.',404);
      if (method !== 'GET' && request.headers['sec-fetch-site'] === 'cross-site') invalid('So‘rov rad etildi.',403);
      const token = /(?:^|;\s*)sg_session=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
      const user = token && db.prepare('SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').get(hash(token), Date.now());
      if (path === '/api/catalog' && method === 'GET') return reply({categories, products:db.prepare(publicProducts+' WHERE p.active=1 ORDER BY p.id').all(), today:isoToday()});
      if (path === '/api/session' && method === 'GET') return reply({ user:user || null });
      if (path === '/api/login' && method === 'POST') {
        const data = await body(request), login = username(data.username);
        const ip = request.socket.remoteAddress;
        const currentTime = Date.now();
        for (const [key, record] of attempts) if (record.until <= currentTime) attempts.delete(key);
        const previous = attempts.get(ip) ?? { count:0,until:currentTime + 900000 };
        if (previous.count >= 10) invalid('Ko‘p urinish bo‘ldi. Keyinroq qayta urinib ko‘ring.',429);
        const account = db.prepare('SELECT * FROM users WHERE username=?').get(login);
        const [salt, validHash] = (account?.password ?? dummy).split(':');
        const supplied = typeof data.password === 'string' && data.password.length <= 128 ? data.password : '';
        const [, inputHash] = passwordHash(supplied, salt).split(':');
        if (!account || !timingSafeEqual(Buffer.from(validHash,'hex'),Buffer.from(inputHash,'hex'))) {
          attempts.set(ip,{...previous,count:previous.count+1});
          invalid('Login yoki parol noto‘g‘ri.',401);
        }
        attempts.delete(ip);
        const session = secret(), at = now();
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(currentTime,token ? hash(token) : '');
          db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(hash(session),account.id,currentTime+43200000);
          db.prepare('UPDATE users SET last_login=? WHERE id=?').run(at,account.id);
          if (account.role === 'seller') db.prepare('INSERT INTO activity(seller_id,at) VALUES(?,?)').run(account.id,at);
          db.exec('COMMIT');
        } catch(error) {
          db.exec('ROLLBACK');
          throw error;
        }
        response.setHeader('Set-Cookie',cookie(session,43200));
        return reply({user:{id:account.id,name:account.name,role:account.role}});
      }
      if (path === '/api/logout' && method === 'POST') {
        if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));
        response.setHeader('Set-Cookie',cookie('',0));
        return reply({});
      }
      if (path === '/api/orders' && method === 'POST') return reply(createOrder(db,await body(request)),201);
      if (path === '/api/receipt' && method === 'POST') return reply(receipt(db,(await body(request)).token ?? ''));
      if (!user) invalid('Hisobga kiring.',401);
      if (path === '/api/panel' && method === 'GET') {
        const admin = user.role === 'admin';
        const sellers = admin ? db.prepare(`
          SELECT u.id,u.name,u.username,u.last_login, COUNT(DISTINCT g.id) AS delivered,
                 COALESCE(SUM(l.price*l.quantity-l.discount),0) AS sales
          FROM users u LEFT JOIN seller_orders g ON g.seller_id=u.id AND g.status=3
          LEFT JOIN order_lines l ON l.group_id=g.id WHERE u.role='seller'
          GROUP BY u.id ORDER BY u.id`).all() : [];
        const activity = admin ? db.prepare('SELECT u.name,a.at FROM activity a JOIN users u ON u.id=a.seller_id ORDER BY a.id DESC').all() : [];
        return reply({ groups:orderGroups(db,user), products:admin ? db.prepare(publicProducts).all() : db.prepare(publicProducts+' WHERE p.seller_id=?').all(user.id), sellers, activity });
      }
      if (path === '/api/sellers' && method === 'POST') {
        if (user.role !== 'admin') invalid('Bu amal admin uchun.',403);
        createAccount(db,await body(request),'seller');
        return reply({},201);
      }
      const product = /^\/api\/products(?:\/(\d+))?$/.exec(path);
      if (product && method === 'POST') {
        if (user.role !== 'seller') invalid('Bu amal sotuvchi uchun.',403);
        storeProduct(db,user,await body(request),product[1] ? Number(product[1]) : null);
        return reply({});
      }
      const group = /^\/api\/groups\/(\d+)$/.exec(path);
      if (group && method === 'POST') {
        const id = Number(group[1]), { status } = await body(request);
        if (!Number.isInteger(status) || status < 0 || status >= stages.length) invalid('Buyurtma holati xato.');
        const result = user.role === 'admin' ? db.prepare('UPDATE seller_orders SET status=? WHERE id=?').run(status,id)
          : db.prepare('UPDATE seller_orders SET status=? WHERE id=? AND seller_id=?').run(status,id,user.id);
        if (!result.changes) invalid('Buyurtma topilmadi.',404);
        return reply({});
      }
      invalid('Sahifa topilmadi.',404);
    } catch(error) {
      if (!error.status) console.error(error);
      if (!response.headersSent) reply({error:error.status ? error.message : 'Serverda xato yuz berdi.'},error.status ?? 500);
      else response.end();
    }
  });
}

if (require.main === module) {
  mkdirSync(join(__dirname,'data'),{recursive:true});
  const db = readDatabase(join(__dirname,'data','sweetgift.sqlite'));
  if (process.argv[2] === 'setup-admin') {
    const login = process.argv[3] ?? 'admin';
    const password = process.env.SWEETGIFT_ADMIN_PASSWORD || randomBytes(18).toString('base64url');
    try {
      createAccount(db,{username:login,name:'SweetGift admin',password},'admin');
      console.log('Admin yaratildi. Login:',login);
      if (!process.env.SWEETGIFT_ADMIN_PASSWORD) console.log('Parol:',password);
    } catch (error) {
      console.error(error.message);
      process.exitCode=1;
    } finally {
      db.close();
    }
  } else {
    const port = Number(process.env.SWEETGIFT_PORT || 3000);
    makeServer(db, process.env.SWEETGIFT_SECURE_COOKIES === '1').listen(port,'127.0.0.1',() => console.log(`SweetGift: http://127.0.0.1:${port}`));
  }
}
module.exports = { readDatabase, makeServer, createAccount };
