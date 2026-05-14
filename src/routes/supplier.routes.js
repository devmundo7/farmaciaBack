const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

router.use(authenticateToken);

// Listar fornecedores
router.get('/', async (req, res) => {
  try {
    const suppliers = await prisma.supplier.findMany({
      where: { active: true },
      orderBy: { name: 'asc' }
    });
    res.json(suppliers);
  } catch (error) {
    res.status(500).json({ error: 'Erro ao listar fornecedores' });
  }
});

// Criar fornecedor
router.post('/', async (req, res) => {
  try {
    const { name, phone, email, address } = req.body;
    const supplier = await prisma.supplier.create({
      data: { name, phone, email, address }
    });
    res.status(201).json(supplier);
  } catch (error) {
    res.status(500).json({ error: 'Erro ao criar fornecedor' });
  }
});

// Atualizar fornecedor
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, email, address } = req.body;
    const supplier = await prisma.supplier.update({
      where: { id: parseInt(id) },
      data: { name, phone, email, address }
    });
    res.json(supplier);
  } catch (error) {
    res.status(500).json({ error: 'Erro ao atualizar fornecedor' });
  }
});

// Desativar fornecedor
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.supplier.update({
      where: { id: parseInt(id) },
      data: { active: false }
    });
    res.json({ message: 'Fornecedor desativado' });
  } catch (error) {
    res.status(500).json({ error: 'Erro ao desativar fornecedor' });
  }
});

module.exports = router;