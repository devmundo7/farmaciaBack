const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

router.use(authenticateToken);

// Listar produtos - farmacêutico não vê purchasePrice nem supplier
router.get('/', async (req, res) => {
  try {
    const { search, lowStock, expiring, supplierId } = req.query;
    
    let where = { active: true };
    
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { code: { contains: search } }
      ];
    }
    
    if (lowStock === 'true') {
      where.quantity = { lte: prisma.product.fields.minStock };
    }
    
    if (expiring === 'true') {
      const threeMonthsFromNow = new Date();
      threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + 3);
      where.expirationDate = { lte: threeMonthsFromNow };
    }
    
    if (supplierId) {
      where.supplierId = parseInt(supplierId);
    }

    const products = await prisma.product.findMany({
      where,
      include: {
        supplier: req.user.role === 'ADMIN' // Só admin vê fornecedor
      },
      orderBy: { name: 'asc' }
    });

    // Se for farmacêutico, remove campos sensíveis
    if (req.user.role !== 'ADMIN') {
      const sanitizedProducts = products.map(product => {
        const { purchasePrice, supplierId, supplier, ...rest } = product;
        return rest;
      });
      return res.json(sanitizedProducts);
    }

    res.json(products);
  } catch (error) {
    console.error('Erro ao listar produtos:', error);
    res.status(500).json({ error: 'Erro ao listar produtos' });
  }
});

// Buscar produto para PDV - farmacêutico não vê purchasePrice
router.get('/search', async (req, res) => {
  try {
    const { q } = req.query;
    
    if (!q) {
      return res.json([]);
    }

    const products = await prisma.product.findMany({
      where: {
        active: true,
        quantity: { gt: 0 }, // Só mostra produtos com stock
        OR: [
          { code: { contains: q } },
          { name: { contains: q } }
        ]
      },
      select: {
        id: true,
        code: true,
        name: true,
        price: true,
        quantity: true,
        expirationDate: true,
        minStock: true
      },
      take: 10,
      orderBy: { name: 'asc' }
    });

    res.json(products);
  } catch (error) {
    console.error('Erro ao buscar produtos:', error);
    res.status(500).json({ error: 'Erro ao buscar produtos' });
  }
});

// Criar produto - admin pode definir purchasePrice
router.post('/', requireAdmin, async (req, res) => {
  try {
    const { code, name, description, purchasePrice, price, quantity, minStock, expirationDate, supplierId } = req.body;

    const product = await prisma.product.create({
      data: {
        code,
        name,
        description,
        purchasePrice: parseFloat(purchasePrice) || 0,
        price: parseFloat(price),
        quantity: parseInt(quantity),
        minStock: parseInt(minStock) || 10,
        expirationDate: expirationDate ? new Date(expirationDate) : null,
        supplierId: supplierId ? parseInt(supplierId) : null
      },
      include: {
        supplier: true
      }
    });

    res.status(201).json(product);
  } catch (error) {
    console.error('Erro ao criar produto:', error);
    res.status(500).json({ error: 'Erro ao criar produto' });
  }
});

// Atualizar produto
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { code, name, description, purchasePrice, price, quantity, minStock, expirationDate, supplierId } = req.body;

    const product = await prisma.product.update({
      where: { id: parseInt(id) },
      data: {
        code,
        name,
        description,
        purchasePrice: parseFloat(purchasePrice) || 0,
        price: parseFloat(price),
        quantity: parseInt(quantity),
        minStock: parseInt(minStock),
        expirationDate: expirationDate ? new Date(expirationDate) : null,
        supplierId: supplierId ? parseInt(supplierId) : null
      },
      include: {
        supplier: true
      }
    });

    res.json(product);
  } catch (error) {
    console.error('Erro ao atualizar produto:', error);
    res.status(500).json({ error: 'Erro ao atualizar produto' });
  }
});

// Desativar produto
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.product.update({
      where: { id: parseInt(id) },
      data: { active: false }
    });
    res.json({ message: 'Produto desativado com sucesso' });
  } catch (error) {
    res.status(500).json({ error: 'Erro ao desativar produto' });
  }
});

// Alertas de produtos
router.get('/alerts', async (req, res) => {
  try {
    const alerts = [];
    
    const lowStock = await prisma.product.findMany({
      where: {
        active: true,
        quantity: { lte: prisma.product.fields.minStock }
      },
      select: {
        id: true,
        code: true,
        name: true,
        quantity: true,
        minStock: true,
        expirationDate: true
      }
    });
    
    if (lowStock.length > 0) {
      alerts.push({ type: 'LOW_STOCK', products: lowStock });
    }
    
    const threeMonthsFromNow = new Date();
    threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + 3);
    
    const expiring = await prisma.product.findMany({
      where: {
        active: true,
        expirationDate: { lte: threeMonthsFromNow }
      },
      select: {
        id: true,
        code: true,
        name: true,
        expirationDate: true,
        quantity: true
      }
    });
    
    if (expiring.length > 0) {
      alerts.push({ type: 'EXPIRING', products: expiring });
    }
    
    res.json(alerts);
  } catch (error) {
    res.status(500).json({ error: 'Erro ao buscar alertas' });
  }
});

module.exports = router;