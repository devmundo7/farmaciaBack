const express = require('express');
const { PrismaClient } = require('@prisma/client');
const PDFDocument = require('pdfkit');
const { authenticateToken } = require('../middleware/auth');
const { format } = require('date-fns');
const { ptBR } = require('date-fns/locale');

const router = express.Router();
const prisma = new PrismaClient();

router.use(authenticateToken);

// Relatório de Vendas
router.get('/sales', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    let where = {};
    if (startDate && endDate) {
      where.createdAt = {
        gte: new Date(startDate),
        lte: new Date(endDate)
      };
    }

    const sales = await prisma.sale.findMany({
      where,
      include: {
        user: { select: { name: true } },
        items: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    doc.pipe(res);

    // Cabeçalho
    doc.fontSize(20).font('Helvetica-Bold').text('Farmácia Tchinossole', { align: 'center' });
    doc.fontSize(16).text('Relatório de Vendas', { align: 'center' });
    doc.moveDown();

    if (startDate && endDate) {
      doc.fontSize(10).text(`Período: ${new Date(startDate).toLocaleDateString('pt-BR')} a ${new Date(endDate).toLocaleDateString('pt-BR')}`, { align: 'center' });
      doc.moveDown();
    }

    let totalGeral = 0;
    
    for (const sale of sales) {
      doc.fontSize(12).font('Helvetica-Bold').text(`Fatura: ${sale.invoiceNumber}`);
      doc.fontSize(10).font('Helvetica');
      doc.text(`Data: ${format(new Date(sale.createdAt), "dd/MM/yyyy HH:mm")}`);
      doc.text(`Cliente: ${sale.customerName}`);
      doc.text(`Atendente: ${sale.user.name}`);
      doc.moveDown(0.5);

      // Itens
      sale.items.forEach(item => {
        doc.text(`  ${item.productName} - Qtd: ${item.quantity} - ${item.subtotal.toFixed(2)} Kz`);
      });

      doc.font('Helvetica-Bold');
      doc.text(`  Total: ${sale.total.toFixed(2)} Kz`);
      doc.moveDown();
      
      totalGeral += sale.total;
    }

    doc.moveDown();
    doc.fontSize(14).font('Helvetica-Bold');
    doc.text(`TOTAL GERAL: ${totalGeral.toFixed(2)} Kz`, { align: 'right' });

    doc.end();
  } catch (error) {
    res.status(500).json({ error: 'Erro ao gerar relatório' });
  }
});

// Relatório de Stock
router.get('/stock', async (req, res) => {
  try {
    const products = await prisma.product.findMany({
      where: { active: true },
      include: { supplier: true },
      orderBy: { name: 'asc' }
    });

    const doc = new PDFDocument({ size: 'A4', margin: 50, landscape: true });
    res.setHeader('Content-Type', 'application/pdf');
    doc.pipe(res);

    doc.fontSize(18).font('Helvetica-Bold').text('Relatório de Stock', { align: 'center' });
    doc.moveDown();

    // Cabeçalho da tabela
    doc.fontSize(10).font('Helvetica-Bold');
    doc.text('Código', 50, doc.y, { width: 80 });
    doc.text('Produto', 130, doc.y, { width: 200 });
    doc.text('Qtd', 330, doc.y, { width: 50, align: 'center' });
    doc.text('Mín.', 380, doc.y, { width: 50, align: 'center' });
    doc.text('Validade', 430, doc.y, { width: 100 });
    doc.text('Fornecedor', 530, doc.y, { width: 150 });
    doc.moveDown();

    doc.font('Helvetica');
    
    products.forEach(product => {
      const isLowStock = product.quantity <= product.minStock;
      const isExpiring = product.expirationDate && product.expirationDate <= new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
      
      if (isLowStock || isExpiring) {
        doc.font('Helvetica-Bold');
      }
      
      doc.text(product.code, 50, doc.y, { width: 80 });
      doc.text(product.name, 130, doc.y, { width: 200 });
      doc.text(product.quantity.toString(), 330, doc.y, { width: 50, align: 'center' });
      doc.text(product.minStock.toString(), 380, doc.y, { width: 50, align: 'center' });
      doc.text(product.expirationDate ? new Date(product.expirationDate).toLocaleDateString('pt-BR') : '-', 430, doc.y, { width: 100 });
      doc.text(product.supplier?.name || '-', 530, doc.y, { width: 150 });
      doc.moveDown(0.5);
      
      doc.font('Helvetica');
    });

    doc.end();
  } catch (error) {
    res.status(500).json({ error: 'Erro ao gerar relatório' });
  }
});

// Relatório Financeiro
router.get('/financial', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    let where = {};
    if (startDate && endDate) {
      where.createdAt = {
        gte: new Date(startDate),
        lte: new Date(endDate)
      };
    }

    const sales = await prisma.sale.findMany({
      where,
      orderBy: { createdAt: 'asc' }
    });

    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    doc.pipe(res);

    doc.fontSize(20).font('Helvetica-Bold').text('Farmácia Tchinossole', { align: 'center' });
    doc.fontSize(16).text('Relatório Financeiro', { align: 'center' });
    doc.moveDown();

    if (startDate && endDate) {
      doc.fontSize(10).text(`Período: ${new Date(startDate).toLocaleDateString('pt-BR')} a ${new Date(endDate).toLocaleDateString('pt-BR')}`, { align: 'center' });
      doc.moveDown();
    }

    const totalVendas = sales.reduce((sum, sale) => sum + sale.total, 0);
    const mediaDiaria = sales.length > 0 ? totalVendas / sales.length : 0;
    
    doc.fontSize(12).font('Helvetica-Bold').text('Resumo Financeiro');
    doc.fontSize(10).font('Helvetica');
    doc.moveDown(0.5);
    doc.text(`Total de Vendas: ${sales.length}`);
    doc.text(`Faturamento Total: ${totalVendas.toFixed(2)} Kz`);
    doc.text(`Média por Venda: ${mediaDiaria.toFixed(2)} Kz`);

    doc.end();
  } catch (error) {
    res.status(500).json({ error: 'Erro ao gerar relatório' });
  }
});

module.exports = router;