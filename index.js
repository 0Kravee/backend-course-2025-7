require('dotenv').config();

const http = require('http');
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { Pool } = require('pg');

// Swagger imports
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

// ─── Config from .env ─────────────────────────────────────────────────────────
const HOST = process.env.HOST || '0.0.0.0';
const PORT = parseInt(process.env.PORT, 10) || 3000;
const CACHE_DIR = path.resolve(process.env.CACHE_DIR || './cache');

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`Created cache directory: ${CACHE_DIR}`);
}

// ─── PostgreSQL Pool ──────────────────────────────────────────────────────────
const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT, 10) || 5432,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

pool.on('error', (err) => {
  console.error('Unexpected DB error:', err);
});

const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ─── Swagger Configuration ────────────────────────────────────────────────────
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Inventory API',
      version: '1.0.0',
      description: 'API для керування інвентарем — LNU Faculty of Electronics',
    },
    servers: [{ url: `http://localhost:${PORT}` }],
    paths: {
      '/inventory': {
        get: {
          summary: 'Отримати список усіх предметів',
          responses: { 200: { description: 'Успішно' } }
        }
      },
      '/register': {
        post: {
          summary: 'Реєстрація нового предмета',
          requestBody: {
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    inventory_name: { type: 'string' },
                    description: { type: 'string' },
                    photo: { type: 'string', format: 'binary' }
                  },
                  required: ['inventory_name']
                }
              }
            }
          },
          responses: { 201: { description: 'Створено' } }
        }
      },
      '/inventory/{id}': {
        get: {
          summary: 'Отримати предмет за ID',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'OK' }, 404: { description: 'Не знайдено' } }
        },
        put: {
          summary: 'Оновити дані предмета',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            content: { 'application/json': { schema: { type: 'object', properties: { inventory_name: { type: 'string' }, description: { type: 'string' } } } } }
          },
          responses: { 200: { description: 'Оновлено' } }
        },
        delete: {
          summary: 'Видалити предмет',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Видалено' } }
        }
      },
      '/inventory/{id}/photo': {
        get: {
          summary: 'Отримати фото предмета',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: {
            200: { description: 'Фото у форматі image/jpeg', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } },
            404: { description: 'Фото не знайдено' }
          }
        },
        put: {
          summary: 'Замінити фото предмета',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: { photo: { type: 'string', format: 'binary' } },
                  required: ['photo']
                }
              }
            }
          },
          responses: {
            200: { description: 'Фото оновлено' },
            400: { description: 'Файл не передано' },
            404: { description: 'Предмет не знайдено' }
          }
        }
      },
      '/search': {
        post: {
          summary: 'Пошук предмета за ID',
          requestBody: {
            content: {
              'application/x-www-form-urlencoded': {
                schema: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    includePhoto: { type: 'string', enum: ['true', 'false'] }
                  },
                  required: ['id']
                }
              }
            }
          },
          responses: { 200: { description: 'Результат пошуку' } }
        }
      }
    }
  },
  apis: [],
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// ─── Multer setup ─────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CACHE_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${uuidv4()}${ext}`);
  },
});
const upload = multer({ storage });

function methodNotAllowed(req, res) {
  res.status(405).send('Method Not Allowed');
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get('/inventory', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM inventory ORDER BY created_at DESC');
    const items = rows.map((item) => ({
      id: item.id,
      inventory_name: item.inventory_name,
      description: item.description,
      photo_url: item.photo ? `/inventory/${item.id}/photo` : null,
    }));
    return res.status(200).json(items);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.post('/register', upload.single('photo'), async (req, res) => {
  const { inventory_name, description } = req.body;
  if (!inventory_name || inventory_name.trim() === '') {
    return res.status(400).json({ error: 'inventory_name is required' });
  }
  const id = uuidv4();
  const photoFile = req.file ? req.file.filename : null;
  try {
    await pool.query(
      'INSERT INTO inventory (id, inventory_name, description, photo) VALUES ($1, $2, $3, $4)',
      [id, inventory_name.trim(), description || '', photoFile]
    );
    return res.status(201).json({ id, message: 'Item registered successfully' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.get('/inventory/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM inventory WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Item not found' });
    const item = rows[0];
    return res.status(200).json({
      id: item.id,
      inventory_name: item.inventory_name,
      description: item.description,
      photo_url: item.photo ? `/inventory/${item.id}/photo` : null,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.put('/inventory/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM inventory WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Item not found' });

    const item = rows[0];
    const inventory_name = req.body.inventory_name !== undefined ? req.body.inventory_name : item.inventory_name;
    const description   = req.body.description   !== undefined ? req.body.description   : item.description;

    const { rows: updated } = await pool.query(
      'UPDATE inventory SET inventory_name = $1, description = $2 WHERE id = $3 RETURNING *',
      [inventory_name, description, req.params.id]
    );
    return res.status(200).json({ message: 'Item updated', item: updated[0] });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.delete('/inventory/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM inventory WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Item not found' });

    const item = rows[0];
    if (item.photo) {
      const photoPath = path.join(CACHE_DIR, item.photo);
      if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
    }
    await pool.query('DELETE FROM inventory WHERE id = $1', [req.params.id]);
    return res.status(200).json({ message: 'Item deleted' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.get('/inventory/:id/photo', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT photo FROM inventory WHERE id = $1', [req.params.id]);
    if (rows.length === 0 || !rows[0].photo) return res.status(404).json({ error: 'Photo not found' });
    const photoPath = path.join(CACHE_DIR, rows[0].photo);
    res.setHeader('Content-Type', 'image/jpeg');
    return res.status(200).sendFile(photoPath);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.put('/inventory/:id/photo', upload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Photo file is required' });
  try {
    const { rows } = await pool.query('SELECT photo FROM inventory WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Item not found' });

    // Delete old photo file if exists
    const oldPhoto = rows[0].photo;
    if (oldPhoto) {
      const oldPath = path.join(CACHE_DIR, oldPhoto);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }

    await pool.query('UPDATE inventory SET photo = $1 WHERE id = $2', [req.file.filename, req.params.id]);
    return res.status(200).json({ message: 'Photo updated', photo_url: `/inventory/${req.params.id}/photo` });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.post('/search', async (req, res) => {
  const { id, includePhoto } = req.body;
  try {
    const { rows } = await pool.query('SELECT * FROM inventory WHERE id = $1', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Item not found' });
    const item = rows[0];
    const result = { id: item.id, inventory_name: item.inventory_name, description: item.description };
    if (includePhoto === 'on' || includePhoto === 'true' || includePhoto === '1') {
      result.photo_url = item.photo ? `/inventory/${item.id}/photo` : null;
    }
    return res.status(200).json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.get('/RegisterForm.html', (req, res) => res.sendFile(path.join(__dirname, 'RegisterForm.html')));
app.get('/SearchForm.html',   (req, res) => res.sendFile(path.join(__dirname, 'SearchForm.html')));

// ─── 405 Handlers ─────────────────────────────────────────────────────────────
app.all('/register',              methodNotAllowed);
app.all('/inventory',             methodNotAllowed);
app.all('/inventory/:id/photo',   methodNotAllowed);
app.all('/inventory/:id',         methodNotAllowed);
app.all('/search',                methodNotAllowed);

// ─── Start server ─────────────────────────────────────────────────────────────
const server = http.createServer(app);
server.listen(PORT, HOST, () => {
  console.log(`Inventory service running at http://${HOST}:${PORT}`);
  console.log(`Swagger documentation: http://${HOST}:${PORT}/api-docs`);
});
