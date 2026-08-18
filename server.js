// ── server.js ────────────────────────────────────────────────
// npm install express cors mssql bcrypt jsonwebtoken nodemailer dotenv
require('dotenv').config();

const express    = require('express');
const cors       = require('cors');
const sql        = require('mssql');
const bcrypt     = require('bcrypt');
const jwt        = require('jsonwebtoken');
const nodemailer = require('nodemailer');

const path = require('path');
const app = express();
app.use(cors({
    origin: ['http://localhost:3000','http://localhost:5500','http://127.0.0.1:5500','http://localhost:5501','http://127.0.0.1:5501'],
    credentials: true
}));
app.use(express.json());

// HTML/CSS/JS dosyalarini sun (index.html, style.css, burn.js)
app.use(express.static(path.join(__dirname)));

const JWT_SECRET = process.env.JWT_SECRET;

// ── DB ────────────────────────────────────────────────────────
const poolPromise = new sql.ConnectionPool({
    server: process.env.DB_SERVER, database: process.env.DB_DATABASE,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: { trustServerCertificate: true, encrypt: false }
}).connect()
  .then(p => { console.log('✅ DB bağlantısı başarılı'); return p; })
  .catch(e => { console.error('❌ DB hatası:', e.message); process.exit(1); });

// ── E-POSTA (Gmail) ─────────────────────
const mailer = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
});

// ── MIDDLEWARE ────────────────────────────────────────────────
function auth(req, res, next) {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ message: 'Token gerekli' });
    try { req.user = jwt.verify(token, JWT_SECRET); next(); }
    catch { res.status(403).json({ message: 'Geçersiz token' }); }
}
function adminOnly(req, res, next) {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin yetkisi gerekli' });
    next();
}

// ══════════════════════════════════════════════════════════════
//  AUTH
// ══════════════════════════════════════════════════════════════

// Admin girişi — şifre ile direkt
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ message: 'Zorunlu alanlar eksik' });
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('u', sql.NVarChar, username)
            .query('SELECT * FROM users WHERE username=@u AND is_active=1');
        const user = r.recordset[0];
        if (!user) return res.status(401).json({ message: 'Kullanıcı adı veya şifre hatalı' });
        if (!await bcrypt.compare(password, user.password_hash))
            return res.status(401).json({ message: 'Kullanıcı adı veya şifre hatalı' });
        await pool.request().input('id', sql.Int, user.id)
            .query('UPDATE users SET last_login=GETDATE() WHERE id=@id');
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, fullName: user.full_name, storeId: user.store_id, branchId: user.branch_id },
            JWT_SECRET, { expiresIn: '8h' }
        );
        res.json({ token, user: { id: user.id, username: user.username, role: user.role, fullName: user.full_name } });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Çalışan girişi Adım 1 — kullanıcı adı gönder → OTP maile gider
app.post('/api/login/request-otp', async (req, res) => {
    const { username } = req.body;
    try {
        const pool = await poolPromise;
        const r = await pool.request().input('u', sql.NVarChar, username)
            .query('SELECT * FROM users WHERE username=@u AND is_active=1');
        const user = r.recordset[0];
        if (!user || !user.email) return res.status(404).json({ message: 'Kullanıcı bulunamadı' });

        const code = Math.floor(100000 + Math.random() * 900000).toString();
        const exp  = new Date(Date.now() + 2 * 60 * 1000); // 2 dakika

        await pool.request()
            .input('uid', sql.Int, user.id)
            .input('code', sql.NVarChar, code)
            .input('exp', sql.DateTime, exp)
            .query('INSERT INTO otp_codes(user_id,code,expires_at) VALUES(@uid,@code,@exp)');

        // Mail gönder
        await mailer.sendMail({
            from: `"Şıkı Stok" <${process.env.GMAIL_USER}>`,
            to: user.email,
            subject: 'Giriş Kodunuz',
            html: `<div style="font-family:sans-serif;padding:20px">
                     <h2>🔐 Giriş Kodu</h2>
                     <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#c8660a">${code}</p>
                     <p>Bu kod 2 dakika geçerlidir.</p>
                   </div>`
        });

        res.json({ message: 'Kod e-posta adresinize gönderildi', email: user.email.replace(/(.{2})(.*)(@.*)/, '$1***$3') });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Çalışan girişi Adım 2 — OTP ile doğrula
app.post('/api/login/verify-otp', async (req, res) => {
    const { username, code } = req.body;
    try {
        const pool = await poolPromise;
        const r = await pool.request().input('u', sql.NVarChar, username)
            .query('SELECT * FROM users WHERE username=@u AND is_active=1');
        const user = r.recordset[0];
        if (!user) return res.status(401).json({ message: 'Kullanıcı bulunamadı' });

        const otpR = await pool.request()
            .input('uid', sql.Int, user.id).input('code', sql.NVarChar, code)
            .query('SELECT TOP 1 * FROM otp_codes WHERE user_id=@uid AND code=@code AND used=0 AND expires_at > GETDATE() ORDER BY created_at DESC');
        const otp = otpR.recordset[0];
        if (!otp) return res.status(401).json({ message: 'Kod hatalı veya süresi dolmuş' });

        await pool.request().input('id', sql.Int, otp.id).query('UPDATE otp_codes SET used=1 WHERE id=@id');
        await pool.request().input('id', sql.Int, user.id).query('UPDATE users SET last_login=GETDATE() WHERE id=@id');

        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, fullName: user.full_name, storeId: user.store_id, branchId: user.branch_id },
            JWT_SECRET, { expiresIn: '8h' }
        );
        res.json({ token, user: { id: user.id, username: user.username, role: user.role, fullName: user.full_name } });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  MAĞAZALAR
// ══════════════════════════════════════════════════════════════
app.get('/api/stores', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const r = await pool.request().query(`
            SELECT s.*, COUNT(b.id) as branch_count,
                   (SELECT COUNT(*) FROM employees e WHERE e.store_id=s.id AND e.is_active=1) as employee_count
            FROM stores s LEFT JOIN branches b ON b.store_id=s.id
            GROUP BY s.id,s.store_name,s.category,s.address,s.phone,s.email,s.tax_no,s.is_active,s.created_by,s.created_at`);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/stores', auth, adminOnly, async (req, res) => {
    const { store_name, category, address, phone, email, tax_no } = req.body;
    if (!store_name) return res.status(400).json({ message: 'Mağaza adı zorunlu' });
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('n', sql.NVarChar, store_name).input('c', sql.NVarChar, category)
            .input('a', sql.NVarChar, address).input('p', sql.NVarChar, phone)
            .input('e', sql.NVarChar, email).input('t', sql.NVarChar, tax_no)
            .input('cb', sql.Int, req.user.id)
            .query('INSERT INTO stores(store_name,category,address,phone,email,tax_no,created_by) OUTPUT INSERTED.id VALUES(@n,@c,@a,@p,@e,@t,@cb)');
        res.json({ message: 'Mağaza oluşturuldu', id: r.recordset[0].id });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.put('/api/stores/:id', auth, adminOnly, async (req, res) => {
    const { store_name, category, address, phone, email, tax_no, is_active } = req.body;
    try {
        const pool = await poolPromise;
        await pool.request()
            .input('id', sql.Int, req.params.id)
            .input('n', sql.NVarChar, store_name).input('c', sql.NVarChar, category)
            .input('a', sql.NVarChar, address).input('p', sql.NVarChar, phone)
            .input('e', sql.NVarChar, email).input('t', sql.NVarChar, tax_no)
            .input('ia', sql.Bit, is_active)
            .query('UPDATE stores SET store_name=@n,category=@c,address=@a,phone=@p,email=@e,tax_no=@t,is_active=@ia WHERE id=@id');
        res.json({ message: 'Güncellendi' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  ŞUBELER
// ══════════════════════════════════════════════════════════════
app.get('/api/branches', auth, async (req, res) => {
    const { store_id } = req.query;
    try {
        const pool = await poolPromise;
        let q = 'SELECT b.*, s.store_name FROM branches b JOIN stores s ON s.id=b.store_id WHERE b.is_active=1';
        const req2 = pool.request();
        if (store_id) { q += ' AND b.store_id=@sid'; req2.input('sid', sql.Int, store_id); }
        const r = await req2.query(q);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/branches', auth, adminOnly, async (req, res) => {
    const { store_id, branch_name, branch_code, address, phone, manager_name } = req.body;
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('sid', sql.Int, store_id).input('bn', sql.NVarChar, branch_name)
            .input('bc', sql.NVarChar, branch_code).input('a', sql.NVarChar, address)
            .input('p', sql.NVarChar, phone).input('m', sql.NVarChar, manager_name)
            .query('INSERT INTO branches(store_id,branch_name,branch_code,address,phone,manager_name) OUTPUT INSERTED.id VALUES(@sid,@bn,@bc,@a,@p,@m)');
        res.json({ message: 'Şube eklendi', id: r.recordset[0].id });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  ÇALIŞANLAR
// ══════════════════════════════════════════════════════════════
app.get('/api/employees', auth, async (req, res) => {
    const { store_id, branch_id } = req.query;
    try {
        const pool = await poolPromise;
        let q = `SELECT e.*, u.username, u.email as user_email, u.last_login,
                        s.store_name, b.branch_name
                 FROM employees e
                 LEFT JOIN users u ON u.id=e.user_id
                 LEFT JOIN stores s ON s.id=e.store_id
                 LEFT JOIN branches b ON b.id=e.branch_id
                 WHERE e.is_active=1`;
        const req2 = pool.request();
        if (store_id)  { q += ' AND e.store_id=@sid';  req2.input('sid', sql.Int, store_id); }
        if (branch_id) { q += ' AND e.branch_id=@bid'; req2.input('bid', sql.Int, branch_id); }
        const r = await req2.query(q);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/employees', auth, adminOnly, async (req, res) => {
    const { store_id, branch_id, first_name, last_name, national_id,
            birth_date, hire_date, position, phone, email, address,
            salary, username, password } = req.body;
    if (!first_name || !last_name || !store_id || !username || !password)
        return res.status(400).json({ message: 'Zorunlu alanlar eksik' });
    try {
        const pool = await poolPromise;
        const hash = await bcrypt.hash(password, 10);
        // Önce user oluştur
        const ur = await pool.request()
            .input('u', sql.NVarChar, username).input('e', sql.NVarChar, email)
            .input('h', sql.NVarChar, hash).input('r', sql.NVarChar, 'employee')
            .input('f', sql.NVarChar, `${first_name} ${last_name}`)
            .input('sid', sql.Int, store_id).input('bid', sql.Int, branch_id)
            .query('INSERT INTO users(username,email,password_hash,role,full_name,store_id,branch_id) OUTPUT INSERTED.id VALUES(@u,@e,@h,@r,@f,@sid,@bid)');
        const userId = ur.recordset[0].id;
        // Sonra employee
        const er = await pool.request()
            .input('uid', sql.Int, userId).input('sid', sql.Int, store_id)
            .input('bid', sql.Int, branch_id || null)
            .input('fn', sql.NVarChar, first_name).input('ln', sql.NVarChar, last_name)
            .input('ni', sql.NVarChar, national_id).input('bd', sql.Date, birth_date || null)
            .input('hd', sql.Date, hire_date || null).input('pos', sql.NVarChar, position)
            .input('ph', sql.NVarChar, phone).input('em', sql.NVarChar, email)
            .input('ad', sql.NVarChar, address).input('sal', sql.Decimal(10,2), salary || null)
            .query(`INSERT INTO employees(user_id,store_id,branch_id,first_name,last_name,national_id,
                    birth_date,hire_date,position,phone,email,address,salary)
                    OUTPUT INSERTED.id VALUES(@uid,@sid,@bid,@fn,@ln,@ni,@bd,@hd,@pos,@ph,@em,@ad,@sal)`);
        res.json({ message: 'Çalışan eklendi', id: er.recordset[0].id });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.put('/api/employees/:id', auth, adminOnly, async (req, res) => {
    const { first_name, last_name, position, phone, email, address, branch_id, salary, is_active } = req.body;
    try {
        const pool = await poolPromise;
        await pool.request()
            .input('id', sql.Int, req.params.id)
            .input('fn', sql.NVarChar, first_name).input('ln', sql.NVarChar, last_name)
            .input('pos', sql.NVarChar, position).input('ph', sql.NVarChar, phone)
            .input('em', sql.NVarChar, email).input('ad', sql.NVarChar, address)
            .input('bid', sql.Int, branch_id).input('sal', sql.Decimal(10,2), salary)
            .input('ia', sql.Bit, is_active)
            .query('UPDATE employees SET first_name=@fn,last_name=@ln,position=@pos,phone=@ph,email=@em,address=@ad,branch_id=@bid,salary=@sal,is_active=@ia WHERE id=@id');
        res.json({ message: 'Güncellendi' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  VARDİYA / PUANTAJ
// ══════════════════════════════════════════════════════════════
app.get('/api/shifts', auth, async (req, res) => {
    const { employee_id, branch_id, date } = req.query;
    try {
        const pool = await poolPromise;
        let q = `SELECT sh.*, e.first_name, e.last_name, b.branch_name,
                        DATEDIFF(MINUTE,sh.clock_in,ISNULL(sh.clock_out,GETDATE())) as duration_min
                 FROM shifts sh JOIN employees e ON e.id=sh.employee_id
                 LEFT JOIN branches b ON b.id=sh.branch_id WHERE 1=1`;
        const r2 = pool.request();
        if (employee_id) { q += ' AND sh.employee_id=@eid'; r2.input('eid', sql.Int, employee_id); }
        if (branch_id)   { q += ' AND sh.branch_id=@bid';   r2.input('bid', sql.Int, branch_id); }
        if (date)        { q += ' AND CAST(sh.clock_in AS DATE)=@d'; r2.input('d', sql.Date, date); }
        q += ' ORDER BY sh.clock_in DESC';
        const r = await r2.query(q);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/shifts/clock-in', auth, async (req, res) => {
    const { employee_id, branch_id } = req.body;
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('eid', sql.Int, employee_id).input('bid', sql.Int, branch_id)
            .query('INSERT INTO shifts(employee_id,branch_id) OUTPUT INSERTED.id,INSERTED.clock_in VALUES(@eid,@bid)');
        res.json({ message: 'Giriş kaydedildi', ...r.recordset[0] });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/shifts/clock-out/:id', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        await pool.request().input('id', sql.Int, req.params.id)
            .query('UPDATE shifts SET clock_out=GETDATE() WHERE id=@id AND clock_out IS NULL');
        res.json({ message: 'Çıkış kaydedildi' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  KATEGORİLER
// ══════════════════════════════════════════════════════════════
app.get('/api/categories', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('sid', sql.Int, req.query.store_id || null)
            .query('SELECT * FROM categories WHERE store_id=@sid OR @sid IS NULL ORDER BY name');
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/categories', auth, adminOnly, async (req, res) => {
    const { name, store_id, parent_id } = req.body;
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('n', sql.NVarChar, name).input('sid', sql.Int, store_id)
            .input('pid', sql.Int, parent_id || null)
            .query('INSERT INTO categories(name,store_id,parent_id) OUTPUT INSERTED.id VALUES(@n,@sid,@pid)');
        res.json({ message: 'Kategori eklendi', id: r.recordset[0].id });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  ÜRÜNLER
// ══════════════════════════════════════════════════════════════
app.get('/api/products', auth, async (req, res) => {
    const { store_id, category_id, barcode, search } = req.query;
    try {
        const pool = await poolPromise;
        let q = `SELECT p.*, c.name as category_name, s.store_name
                 FROM products p LEFT JOIN categories c ON c.id=p.category_id
                 LEFT JOIN stores s ON s.id=p.store_id WHERE p.is_active=1`;
        const r2 = pool.request();
        if (store_id)    { q += ' AND p.store_id=@sid';       r2.input('sid', sql.Int, store_id); }
        if (category_id) { q += ' AND p.category_id=@cid';    r2.input('cid', sql.Int, category_id); }
        if (barcode)     { q += ' AND p.barcode=@bc';         r2.input('bc', sql.NVarChar, barcode); }
        if (search)      { q += ' AND p.name LIKE @s';        r2.input('s', sql.NVarChar, `%${search}%`); }
        const r = await r2.query(q + ' ORDER BY p.name');
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/products', auth, adminOnly, async (req, res) => {
    const { store_id, category_id, barcode, name, description,
            unit, unit_price, cost_price, tax_rate, min_stock } = req.body;
    if (!name || !store_id) return res.status(400).json({ message: 'Ad ve mağaza zorunlu' });
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('sid', sql.Int, store_id).input('cid', sql.Int, category_id || null)
            .input('bc', sql.NVarChar, barcode || null).input('n', sql.NVarChar, name)
            .input('d', sql.NVarChar, description).input('u', sql.NVarChar, unit || 'adet')
            .input('up', sql.Decimal(10,2), unit_price || 0)
            .input('cp', sql.Decimal(10,2), cost_price || 0)
            .input('tr', sql.Decimal(5,2), tax_rate || 18)
            .input('ms', sql.Int, min_stock || 0).input('cb', sql.Int, req.user.id)
            .query(`INSERT INTO products(store_id,category_id,barcode,name,description,unit,
                    unit_price,cost_price,tax_rate,min_stock,created_by)
                    OUTPUT INSERTED.id VALUES(@sid,@cid,@bc,@n,@d,@u,@up,@cp,@tr,@ms,@cb)`);
        res.json({ message: 'Ürün eklendi', id: r.recordset[0].id });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.put('/api/products/:id', auth, adminOnly, async (req, res) => {
    const { name, barcode, unit_price, cost_price, min_stock, category_id, unit, is_active } = req.body;
    try {
        const pool = await poolPromise;
        await pool.request()
            .input('id', sql.Int, req.params.id).input('n', sql.NVarChar, name)
            .input('bc', sql.NVarChar, barcode).input('up', sql.Decimal(10,2), unit_price)
            .input('cp', sql.Decimal(10,2), cost_price).input('ms', sql.Int, min_stock)
            .input('cid', sql.Int, category_id).input('u', sql.NVarChar, unit)
            .input('ia', sql.Bit, is_active)
            .query('UPDATE products SET name=@n,barcode=@bc,unit_price=@up,cost_price=@cp,min_stock=@ms,category_id=@cid,unit=@u,is_active=@ia WHERE id=@id');
        res.json({ message: 'Güncellendi' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  STOK HAREKETLERİ
// ══════════════════════════════════════════════════════════════
app.get('/api/stock', auth, async (req, res) => {
    const { branch_id, store_id, low_stock } = req.query;
    try {
        const pool = await poolPromise;
        let q = 'SELECT * FROM v_stock_by_branch WHERE 1=1';
        const r2 = pool.request();
        if (branch_id) { q += ' AND branch_id=@bid'; r2.input('bid', sql.Int, branch_id); }
        if (store_id)  { q += ' AND store_id=@sid';  r2.input('sid', sql.Int, store_id); }
        if (low_stock) { q += ' AND is_low_stock=1'; }
        const r = await r2.query(q + ' ORDER BY product_name');
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.post('/api/stock/movement', auth, async (req, res) => {
    const { product_id, branch_id, movement_type, quantity, unit_price, note } = req.body;
    if (!product_id || !branch_id || !movement_type || !quantity)
        return res.status(400).json({ message: 'Zorunlu alanlar eksik' });
    try {
        const pool = await poolPromise;
        // Mevcut stoku hesapla
        const cr = await pool.request()
            .input('pid', sql.Int, product_id).input('bid', sql.Int, branch_id)
            .query('SELECT current_stock FROM v_stock_by_branch WHERE product_id=@pid AND branch_id=@bid');
        const before = cr.recordset[0]?.current_stock || 0;
        const after  = ['giris','iade'].includes(movement_type)
            ? before + parseFloat(quantity)
            : before - parseFloat(quantity);

        await pool.request()
            .input('pid', sql.Int, product_id).input('bid', sql.Int, branch_id)
            .input('mt', sql.NVarChar, movement_type).input('qty', sql.Decimal(10,3), quantity)
            .input('bq', sql.Decimal(10,3), before).input('aq', sql.Decimal(10,3), after)
            .input('up', sql.Decimal(10,2), unit_price || null)
            .input('note', sql.NVarChar, note || null).input('cb', sql.Int, req.user.id)
            .query('INSERT INTO stock_movements(product_id,branch_id,movement_type,quantity,before_qty,after_qty,unit_price,note,created_by) VALUES(@pid,@bid,@mt,@qty,@bq,@aq,@up,@note,@cb)');

        res.json({ message: 'Stok hareketi kaydedildi', before, after });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  SATIŞLAR
// ══════════════════════════════════════════════════════════════
app.post('/api/sales', auth, async (req, res) => {
    const { branch_id, items, payment_type, discount, note } = req.body;
    // items: [{product_id, quantity, unit_price, unit}]
    if (!branch_id || !items?.length) return res.status(400).json({ message: 'Eksik veri' });
    try {
        const pool = await poolPromise;
        let subtotal = 0;
        items.forEach(i => subtotal += i.quantity * i.unit_price - (i.item_discount || 0));
        const tax_total = subtotal * 0.18;
        const total     = subtotal + tax_total - (discount || 0);

        const sr = await pool.request()
            .input('bid', sql.Int, branch_id).input('cid', sql.Int, req.user.id)
            .input('sub', sql.Decimal(10,2), subtotal).input('tax', sql.Decimal(10,2), tax_total)
            .input('dis', sql.Decimal(10,2), discount || 0).input('tot', sql.Decimal(10,2), total)
            .input('pt', sql.NVarChar, payment_type || 'nakit').input('n', sql.NVarChar, note || null)
            .query('INSERT INTO sales(branch_id,cashier_id,subtotal,tax_total,discount,total,payment_type,note) OUTPUT INSERTED.id VALUES(@bid,@cid,@sub,@tax,@dis,@tot,@pt,@n)');
        const saleId = sr.recordset[0].id;

        for (const item of items) {
            const lineTotal = item.quantity * item.unit_price - (item.item_discount || 0);
            await pool.request()
                .input('sid', sql.Int, saleId).input('pid', sql.Int, item.product_id)
                .input('qty', sql.Decimal(10,3), item.quantity).input('u', sql.NVarChar, item.unit)
                .input('up', sql.Decimal(10,2), item.unit_price)
                .input('dis', sql.Decimal(10,2), item.item_discount || 0)
                .input('tot', sql.Decimal(10,2), lineTotal)
                .query('INSERT INTO sale_items(sale_id,product_id,quantity,unit,unit_price,discount,total) VALUES(@sid,@pid,@qty,@u,@up,@dis,@tot)');
            // Stok düş
            await pool.request()
                .input('pid', sql.Int, item.product_id).input('bid', sql.Int, branch_id)
                .input('mt', sql.NVarChar, 'satis').input('qty', sql.Decimal(10,3), item.quantity)
                .input('up', sql.Decimal(10,2), item.unit_price).input('cb', sql.Int, req.user.id)
                .input('ref', sql.Int, saleId)
                .query('INSERT INTO stock_movements(product_id,branch_id,movement_type,quantity,unit_price,note,created_by) VALUES(@pid,@bid,@mt,@qty,@up,@ref,@cb)');
        }
        res.json({ message: 'Satış kaydedildi', sale_id: saleId, total });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

app.get('/api/sales', auth, async (req, res) => {
    const { branch_id, date_from, date_to } = req.query;
    try {
        const pool = await poolPromise;
        let q = `SELECT s.*, b.branch_name, u.full_name as cashier_name,
                        (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id=s.id) as item_count
                 FROM sales s LEFT JOIN branches b ON b.id=s.branch_id
                 LEFT JOIN users u ON u.id=s.cashier_id WHERE 1=1`;
        const r2 = pool.request();
        if (branch_id) { q += ' AND s.branch_id=@bid'; r2.input('bid', sql.Int, branch_id); }
        if (date_from) { q += ' AND CAST(s.sale_date AS DATE)>=@df'; r2.input('df', sql.Date, date_from); }
        if (date_to)   { q += ' AND CAST(s.sale_date AS DATE)<=@dt'; r2.input('dt', sql.Date, date_to); }
        q += ' ORDER BY s.sale_date DESC';
        const r = await r2.query(q);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});


// ══════════════════════════════════════════════════════════════
//  VARDIYA (SHIFT) — otomatik giriş/çıkış
// ══════════════════════════════════════════════════════════════

// Giriş yaptığında otomatik clock-in (OTP doğrulama sonrası çağrılır)
app.post('/api/shifts/clock-in', auth, async (req, res) => {
    const { branch_id } = req.body;
    const employee_id = req.body.employee_id || null;
    try {
        const pool = await poolPromise;
        // Kullanıcının çalışan kaydını bul
        const er = await pool.request()
            .input('uid', sql.Int, req.user.id)
            .query('SELECT id, branch_id FROM employees WHERE user_id=@uid AND is_active=1');
        const emp = er.recordset[0];
        const eid = employee_id || emp?.id;
        const bid = branch_id  || emp?.branch_id;
        if (!eid || !bid) return res.status(400).json({ message: 'Çalışan veya şube bulunamadı' });

        // Açık vardiya var mı kontrol et
        const open = await pool.request()
            .input('eid', sql.Int, eid)
            .query('SELECT id FROM shifts WHERE employee_id=@eid AND clock_out IS NULL');
        if (open.recordset.length)
            return res.status(400).json({ message: 'Zaten aktif bir vardiya var', shift_id: open.recordset[0].id });

        const r = await pool.request()
            .input('eid', sql.Int, eid)
            .input('bid', sql.Int, bid)
            .query('INSERT INTO shifts(employee_id,branch_id,clock_in) OUTPUT INSERTED.id VALUES(@eid,@bid,GETDATE())');
        res.json({ message: 'Vardiya başladı', shift_id: r.recordset[0].id });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Çıkış — clock-out
app.post('/api/shifts/clock-out/:id', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        await pool.request()
            .input('id', sql.Int, req.params.id)
            .query('UPDATE shifts SET clock_out=GETDATE() WHERE id=@id AND clock_out IS NULL');
        res.json({ message: 'Vardiya bitti' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Otomatik clock-out (token'daki user'a göre kendi vardiyasını kapat)
app.post('/api/shifts/my-clock-out', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const er = await pool.request()
            .input('uid', sql.Int, req.user.id)
            .query('SELECT id FROM employees WHERE user_id=@uid AND is_active=1');
        const eid = er.recordset[0]?.id;
        if (!eid) return res.status(404).json({ message: 'Çalışan bulunamadı' });
        await pool.request()
            .input('eid', sql.Int, eid)
            .query('UPDATE shifts SET clock_out=GETDATE() WHERE employee_id=@eid AND clock_out IS NULL');
        res.json({ message: 'Çıkış kaydedildi' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Vardiya listesi
app.get('/api/shifts', auth, async (req, res) => {
    const { branch_id, date, employee_id } = req.query;
    try {
        const pool = await poolPromise;
        let q = `SELECT s.*, e.first_name, e.last_name, b.branch_name,
                        DATEDIFF(MINUTE, s.clock_in, ISNULL(s.clock_out, GETDATE())) as duration_min
                 FROM shifts s
                 JOIN employees e ON e.id=s.employee_id
                 JOIN branches b ON b.id=s.branch_id
                 WHERE 1=1`;
        const r2 = pool.request();
        if (branch_id)   { q += ' AND s.branch_id=@bid';   r2.input('bid', sql.Int, branch_id); }
        if (employee_id) { q += ' AND s.employee_id=@eid'; r2.input('eid', sql.Int, employee_id); }
        if (date)        { q += ' AND CAST(s.clock_in AS DATE)=@d'; r2.input('d', sql.Date, date); }
        q += ' ORDER BY s.clock_in DESC';
        const r = await r2.query(q);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Kendi vardiyam
app.get('/api/shifts/my-shift', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const er = await pool.request()
            .input('uid', sql.Int, req.user.id)
            .query('SELECT id FROM employees WHERE user_id=@uid AND is_active=1');
        const eid = er.recordset[0]?.id;
        if (!eid) return res.json({ shift: null });
        const r = await pool.request()
            .input('eid', sql.Int, eid)
            .query(`SELECT s.*, b.branch_name,
                           DATEDIFF(MINUTE, s.clock_in, GETDATE()) as duration_min
                    FROM shifts s JOIN branches b ON b.id=s.branch_id
                    WHERE s.employee_id=@eid AND s.clock_out IS NULL`);
        res.json({ shift: r.recordset[0] || null });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  SEVKİYAT (SHIPMENTS)
// ══════════════════════════════════════════════════════════════

// Sevkiyat listesi
app.get('/api/shipments', auth, async (req, res) => {
    const { status, branch_id } = req.query;
    try {
        const pool = await poolPromise;
        let q = `SELECT sh.*,
                        fb.branch_name as from_branch_name,
                        tb.branch_name as to_branch_name,
                        u.full_name as created_by_name,
                        r.full_name as received_by_name,
                        (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id=sh.id) as item_count
                 FROM shipments sh
                 LEFT JOIN branches fb ON fb.id=sh.from_branch_id
                 JOIN  branches tb ON tb.id=sh.to_branch_id
                 LEFT JOIN users u ON u.id=sh.created_by
                 LEFT JOIN users r ON r.id=sh.received_by
                 WHERE 1=1`;
        const r2 = pool.request();
        if (status)    { q += ' AND sh.status=@st';            r2.input('st', sql.NVarChar, status); }
        if (branch_id) { q += ' AND sh.to_branch_id=@bid';    r2.input('bid', sql.Int, branch_id); }
        q += ' ORDER BY sh.created_at DESC';
        const r = await r2.query(q);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Sevkiyat detayı (ürünler dahil)
app.get('/api/shipments/:id', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const [sh, items] = await Promise.all([
            pool.request().input('id', sql.Int, req.params.id)
                .query(`SELECT sh.*,
                               fb.branch_name as from_branch_name,
                               tb.branch_name as to_branch_name,
                               u.full_name as created_by_name,
                               r.full_name as received_by_name
                        FROM shipments sh
                        LEFT JOIN branches fb ON fb.id=sh.from_branch_id
                        JOIN  branches tb ON tb.id=sh.to_branch_id
                        LEFT JOIN users u ON u.id=sh.created_by
                        LEFT JOIN users r ON r.id=sh.received_by
                        WHERE sh.id=@id`),
            pool.request().input('id', sql.Int, req.params.id)
                .query(`SELECT si.*, p.name as product_name, p.barcode, p.unit
                        FROM shipment_items si
                        JOIN products p ON p.id=si.product_id
                        WHERE si.shipment_id=@id`)
        ]);
        if (!sh.recordset[0]) return res.status(404).json({ message: 'Bulunamadı' });
        res.json({ ...sh.recordset[0], items: items.recordset });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Sevkiyat oluştur (admin)
app.post('/api/shipments', auth, adminOnly, async (req, res) => {
    const { to_branch_id, from_branch_id, items, note, expected_at } = req.body;
    // items: [{product_id, quantity_sent}]
    if (!to_branch_id || !items?.length)
        return res.status(400).json({ message: 'Hedef şube ve ürünler zorunlu' });
    try {
        const pool = await poolPromise;
        const sr = await pool.request()
            .input('to',  sql.Int, to_branch_id)
            .input('from',sql.Int, from_branch_id || null)
            .input('note',sql.NVarChar, note || null)
            .input('cb',  sql.Int, req.user.id)
            .input('exp', sql.DateTime, expected_at || null)
            .query('INSERT INTO shipments(to_branch_id,from_branch_id,note,created_by,expected_at) OUTPUT INSERTED.id VALUES(@to,@from,@note,@cb,@exp)');
        const shipmentId = sr.recordset[0].id;

        for (const item of items) {
            await pool.request()
                .input('sid', sql.Int, shipmentId)
                .input('pid', sql.Int, item.product_id)
                .input('qty', sql.Decimal(10,3), item.quantity_sent)
                .query('INSERT INTO shipment_items(shipment_id,product_id,quantity_sent) VALUES(@sid,@pid,@qty)');
        }
        res.json({ message: 'Sevkiyat oluşturuldu', shipment_id: shipmentId });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Sevkiyatı yola çıkar (admin)
app.post('/api/shipments/:id/dispatch', auth, adminOnly, async (req, res) => {
    try {
        const pool = await poolPromise;
        await pool.request().input('id', sql.Int, req.params.id)
            .query("UPDATE shipments SET status='yolda', shipped_at=GETDATE() WHERE id=@id AND status='hazirlaniyor'");
        res.json({ message: 'Sevkiyat yola çıktı' });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Ürün barkod okut — teslim alım sırasında (çalışan)
app.post('/api/shipments/:id/scan', auth, async (req, res) => {
    const { barcode, quantity } = req.body;
    try {
        const pool = await poolPromise;
        // Barcode ile ürünü bul
        const pr = await pool.request()
            .input('bc', sql.NVarChar, barcode)
            .query('SELECT id FROM products WHERE barcode=@bc');
        if (!pr.recordset[0]) return res.status(404).json({ message: 'Barkod bulunamadı: ' + barcode });
        const productId = pr.recordset[0].id;

        // Sevkiyat kalemini bul
        const ir = await pool.request()
            .input('sid', sql.Int, req.params.id)
            .input('pid', sql.Int, productId)
            .query('SELECT id, quantity_sent, quantity_received FROM shipment_items WHERE shipment_id=@sid AND product_id=@pid');
        if (!ir.recordset[0]) return res.status(404).json({ message: 'Bu ürün sevkiyatta yok' });

        const item = ir.recordset[0];
        const received = parseFloat(item.quantity_received || 0) + parseFloat(quantity || 1);
        const itemStatus = received >= item.quantity_sent ? 'tamam' : 'eksik';

        await pool.request()
            .input('id', sql.Int, item.id)
            .input('qty', sql.Decimal(10,3), received)
            .input('st', sql.NVarChar, itemStatus)
            .query('UPDATE shipment_items SET quantity_received=@qty, barcode_scanned=1, status=@st WHERE id=@id');

        res.json({ message: 'Okutuldu', product_id: productId, received, sent: item.quantity_sent, status: itemStatus });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// Sevkiyatı tamamla / eksik bildir (çalışan)
app.post('/api/shipments/:id/complete', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        // Tüm kalemlere bak
        const ir = await pool.request().input('sid', sql.Int, req.params.id)
            .query('SELECT * FROM shipment_items WHERE shipment_id=@sid');
        const items = ir.recordset;
        const hasExcik = items.some(i => (i.quantity_received || 0) < i.quantity_sent);
        const finalStatus = hasExcik ? 'eksik' : 'tamamlandi';

        // Sevkiyatı güncelle
        await pool.request()
            .input('id', sql.Int, req.params.id)
            .input('st', sql.NVarChar, finalStatus)
            .input('rb', sql.Int, req.user.id)
            .query('UPDATE shipments SET status=@st, received_by=@rb, received_at=GETDATE() WHERE id=@id');

        // Stok hareketleri oluştur (teslim alınan miktarlar kadar giriş)
        const sh = await pool.request().input('id', sql.Int, req.params.id)
            .query('SELECT to_branch_id FROM shipments WHERE id=@id');
        const branchId = sh.recordset[0].to_branch_id;

        for (const item of items) {
            const qty = item.quantity_received || 0;
            if (qty <= 0) continue;
            // Mevcut stok
            const cr = await pool.request()
                .input('pid', sql.Int, item.product_id).input('bid', sql.Int, branchId)
                .query('SELECT ISNULL(current_stock,0) as cs FROM v_stock_by_branch WHERE product_id=@pid AND branch_id=@bid');
            const before = cr.recordset[0]?.cs || 0;
            const after  = before + qty;
            await pool.request()
                .input('pid', sql.Int, item.product_id).input('bid', sql.Int, branchId)
                .input('qty', sql.Decimal(10,3), qty)
                .input('bq', sql.Decimal(10,3), before)
                .input('aq', sql.Decimal(10,3), after)
                .input('cb', sql.Int, req.user.id)
                .input('ref', sql.NVarChar, 'Sevkiyat #' + req.params.id)
                .query('INSERT INTO stock_movements(product_id,branch_id,movement_type,quantity,before_qty,after_qty,note,created_by) VALUES(@pid,@bid,\'giris\',@qty,@bq,@aq,@ref,@cb)');
        }

        res.json({ message: finalStatus === 'tamamlandi' ? 'Sevkiyat eksiksiz teslim alındı!' : 'Sevkiyat eksikli teslim alındı. Raporlandı.', status: finalStatus });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ── Çalışan kendi bilgileri ───────────────────────────────────
app.get('/api/me', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const r = await pool.request()
            .input('uid', sql.Int, req.user.id)
            .query(`SELECT e.*, u.username, u.email, u.last_login,
                           s.store_name, b.branch_name
                    FROM employees e
                    JOIN users u ON u.id=e.user_id
                    LEFT JOIN stores s ON s.id=e.store_id
                    LEFT JOIN branches b ON b.id=e.branch_id
                    WHERE e.user_id=@uid`);
        res.json(r.recordset[0] || {});
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ── Çalışanın kendi şubesinin stoku ──────────────────────────
app.get('/api/my-stock', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const er = await pool.request().input('uid', sql.Int, req.user.id)
            .query('SELECT branch_id FROM employees WHERE user_id=@uid AND is_active=1');
        const bid = er.recordset[0]?.branch_id;
        if (!bid) return res.json([]);
        const { search } = req.query;
        let q = 'SELECT * FROM v_stock_by_branch WHERE branch_id=@bid';
        const r2 = pool.request().input('bid', sql.Int, bid);
        if (search) { q += ' AND product_name LIKE @s'; r2.input('s', sql.NVarChar, '%' + search + '%'); }
        const r = await r2.query(q + ' ORDER BY product_name');
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ── Çalışanın kendi sevkiyatları ─────────────────────────────
app.get('/api/my-shipments', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const er = await pool.request().input('uid', sql.Int, req.user.id)
            .query('SELECT branch_id FROM employees WHERE user_id=@uid AND is_active=1');
        const bid = er.recordset[0]?.branch_id;
        if (!bid) return res.json([]);
        const r = await pool.request().input('bid', sql.Int, bid)
            .query(`SELECT sh.*,
                           fb.branch_name as from_branch_name,
                           u.full_name as created_by_name,
                           (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id=sh.id) as item_count,
                           (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id=sh.id AND si.status='tamam') as received_count
                    FROM shipments sh
                    LEFT JOIN branches fb ON fb.id=sh.from_branch_id
                    LEFT JOIN users u ON u.id=sh.created_by
                    WHERE sh.to_branch_id=@bid AND sh.status IN ('yolda','teslim_bekleniyor','tamamlandi','eksik')
                    ORDER BY sh.created_at DESC`);
        res.json(r.recordset);
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ── Günlük özet (dashboard için) ─────────────────────────────
app.get('/api/dashboard', auth, async (req, res) => {
    try {
        const pool = await poolPromise;
        const today = new Date().toISOString().split('T')[0];
        const [sales, stock, emp] = await Promise.all([
            pool.request().input('d', sql.Date, today).query(`
                SELECT COUNT(*) as sale_count, ISNULL(SUM(total),0) as revenue,
                       ISNULL(SUM(total),0) - ISNULL(SUM(discount),0) as net
                FROM sales WHERE CAST(sale_date AS DATE)=@d AND is_returned=0`),
            pool.request().query('SELECT COUNT(*) as low_count FROM v_stock_by_branch WHERE is_low_stock=1'),
            pool.request().query(`SELECT COUNT(*) as active_count FROM shifts WHERE clock_out IS NULL`)
        ]);
        res.json({
            today_sales:     sales.recordset[0].sale_count,
            today_revenue:   sales.recordset[0].revenue,
            low_stock_count: stock.recordset[0].low_count,
            active_shifts:   emp.recordset[0].active_count
        });
    } catch (e) { res.status(500).json({ message: e.message }); }
});

// ── Sunucu başlat ─────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 Sunucu http://localhost:${PORT} adresinde çalışıyor`);
    console.log('📋 Endpointler:');
    console.log('   POST /api/login');
    console.log('   POST /api/login/request-otp');
    console.log('   POST /api/login/verify-otp');
    console.log('   GET  /api/dashboard');
    console.log('   GET/POST /api/stores');
    console.log('   GET/POST /api/branches');
    console.log('   GET/POST /api/employees');
    console.log('   GET/POST /api/products');
    console.log('   GET      /api/stock');
    console.log('   POST     /api/stock/movement');
    console.log('   GET/POST /api/sales');
    console.log('   GET/POST /api/shipments');
    console.log('   POST /api/shipments/:id/dispatch');
    console.log('   POST /api/shipments/:id/scan');
    console.log('   POST /api/shipments/:id/complete');
    console.log('   GET  /api/me');
    console.log('   GET  /api/my-stock');
    console.log('   GET  /api/my-shipments');
    console.log('   POST /api/shifts/clock-in');
    console.log('   POST /api/shifts/my-clock-out');
});