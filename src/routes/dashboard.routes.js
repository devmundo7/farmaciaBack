const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

router.use(authenticateToken);

// Dashboard Admin com lucros
router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const startOfWeek = new Date();
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
    startOfWeek.setHours(0, 0, 0, 0);

    // Vendas do mês
    const monthlySales = await prisma.sale.aggregate({
      where: { createdAt: { gte: startOfMonth } },
      _sum: { total: true, profit: true, totalCost: true },
      _count: true
    });

    // Vendas da semana
    const weeklySales = await prisma.sale.aggregate({
      where: { createdAt: { gte: startOfWeek } },
      _sum: { total: true, profit: true, totalCost: true },
      _count: true
    });

    // Produtos mais vendidos
    const topProducts = await prisma.saleItem.groupBy({
      by: ['productId', 'productName'],
      _sum: { quantity: true, profit: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5
    });

    // Valor total em stock
    const stockValue = await prisma.product.aggregate({
      where: { active: true },
      _sum: { 
        quantity: true 
      }
    });

    const productsWithValue = await prisma.product.findMany({
      where: { active: true },
      select: {
        price: true,
        purchasePrice: true,
        quantity: true
      }
    });

    const totalStockValue = productsWithValue.reduce((sum, p) => 
      sum + (p.price * p.quantity), 0);
    const totalStockCost = productsWithValue.reduce((sum, p) => 
      sum + (p.purchasePrice * p.quantity), 0);

    // Alertas
    const lowStock = await prisma.product.count({
      where: { 
        active: true,
        quantity: { lte: prisma.product.fields.minStock }
      }
    });

    const threeMonthsFromNow = new Date();
    threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + 3);
    
    const expiringProducts = await prisma.product.count({
      where: {
        active: true,
        expirationDate: { lte: threeMonthsFromNow }
      }
    });

    // Dados para gráfico de vendas diárias com lucro
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);

      const daySales = await prisma.sale.aggregate({
        where: {
          createdAt: { gte: dayStart, lt: dayEnd }
        },
        _sum: { total: true, profit: true }
      });

      last7Days.push({
        date: date.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric' }),
        total: daySales._sum.total || 0,
        profit: daySales._sum.profit || 0
      });
    }

    // Dados para gráfico de lucro mensal
    const last12Months = [];
    for (let i = 11; i >= 0; i--) {
      const date = new Date();
      date.setMonth(date.getMonth() - i);
      const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
      const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 0);

      const monthSales = await prisma.sale.aggregate({
        where: {
          createdAt: { gte: monthStart, lte: monthEnd }
        },
        _sum: { total: true, profit: true }
      });

      last12Months.push({
        month: date.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        total: monthSales._sum.total || 0,
        profit: monthSales._sum.profit || 0
      });
    }

    res.json({
      monthlySales: {
        total: monthlySales._sum.total || 0,
        profit: monthlySales._sum.profit || 0,
        cost: monthlySales._sum.totalCost || 0,
        count: monthlySales._count,
        margin: monthlySales._sum.total 
          ? ((monthlySales._sum.profit / monthlySales._sum.total) * 100).toFixed(2)
          : 0
      },
      weeklySales: {
        total: weeklySales._sum.total || 0,
        profit: weeklySales._sum.profit || 0,
        cost: weeklySales._sum.totalCost || 0,
        count: weeklySales._count,
        margin: weeklySales._sum.total 
          ? ((weeklySales._sum.profit / weeklySales._sum.total) * 100).toFixed(2)
          : 0
      },
      stockValue: {
        total: totalStockValue,
        cost: totalStockCost,
        potentialProfit: totalStockValue - totalStockCost
      },
      topProducts,
      alerts: { lowStock, expiringProducts },
      salesChart: last7Days,
      monthlyChart: last12Months
    });
  } catch (error) {
    console.error('Erro ao carregar dashboard:', error);
    res.status(500).json({ error: 'Erro ao carregar dashboard' });
  }
});

// Dashboard Farmacêutico (sem dados financeiros)
router.get('/pharmacist', async (req, res) => {
  try {
    const topProducts = await prisma.saleItem.groupBy({
      by: ['productId', 'productName'],
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5
    });

    const threeMonthsFromNow = new Date();
    threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + 3);
    
    const expiringProducts = await prisma.product.findMany({
      where: {
        active: true,
        expirationDate: { lte: threeMonthsFromNow }
      },
      select: {
        id: true,
        name: true,
        code: true,
        expirationDate: true
      },
      orderBy: { expirationDate: 'asc' },
      take: 10
    });

    const lowStockProducts = await prisma.product.findMany({
      where: {
        active: true,
        quantity: { lte: prisma.product.fields.minStock }
      },
      select: {
        id: true,
        name: true,
        code: true,
        quantity: true
      },
      orderBy: { quantity: 'asc' },
      take: 10
    });

    res.json({ topProducts, expiringProducts, lowStockProducts });
  } catch (error) {
    console.error('Erro ao carregar dashboard:', error);
    res.status(500).json({ error: 'Erro ao carregar dashboard' });
  }
});

module.exports = router;  