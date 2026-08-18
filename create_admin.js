// node create_admin.js
require('dotenv').config();
const bcrypt = require('bcrypt');
const sql    = require('mssql');

const ayarlar = {
    server: process.env.DB_SERVER, database: process.env.DB_DATABASE,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: { trustServerCertificate: true, encrypt: false }
};

async function run() {
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'Admin123!';
    const hash = await bcrypt.hash(adminPassword, 10);
    const pool = await sql.connect(ayarlar);
    await pool.request()
        .input('u', sql.NVarChar, 'admin')
        .query('DELETE FROM users WHERE username=@u');
    await pool.request()
        .input('u', sql.NVarChar, 'admin')
        .input('e', sql.NVarChar, process.env.INITIAL_ADMIN_EMAIL || 'admin@siki.com')
        .input('h', sql.NVarChar, hash)
        .input('r', sql.NVarChar, 'admin')
        .input('f', sql.NVarChar, 'Sistem Yöneticisi')
        .query('INSERT INTO users(username,email,password_hash,role,full_name) VALUES(@u,@e,@h,@r,@f)');
    console.log('Admin oluşturuldu! Kullanıcı: admin | Şifre: ' + adminPassword);
    console.log('  Güvenlik için ilk girişten sonra bu şifreyi değiştirin.');
    await pool.close();
}
run().catch(e => { console.error('❌', e.message); process.exit(1); });