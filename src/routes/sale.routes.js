const express = require('express');
const { PrismaClient } = require('@prisma/client');
const PDFDocument = require('pdfkit');
const { authenticateToken } = require('../middleware/auth');
const { format } = require('date-fns');
const { ptBR } = require('date-fns/locale');

const router = express.Router();
const prisma = new PrismaClient();

router.use(authenticateToken);

// Criar venda com cálculo de lucro
router.post('/', async (req, res) => {
  try {
    const { items, customerName } = req.body;
    const userId = req.user.id;

    // Buscar produtos para obter preço de compra
    const productIds = items.map(item => item.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, purchasePrice: true, price: true }
    });

    const productMap = {};
    products.forEach(p => { productMap[p.id] = p; });

    // Calcular totais
    let total = 0;
    let totalCost = 0;
    
    const itemsWithCost = items.map(item => {
      const product = productMap[item.productId];
      const subtotal = item.price * item.quantity;
      const cost = (product?.purchasePrice || 0) * item.quantity;
      const profit = subtotal - cost;
      
      total += subtotal;
      totalCost += cost;
      
      return {
        ...item,
        purchasePrice: product?.purchasePrice || 0,
        subtotal,
        cost,
        profit
      };
    });

    const profit = total - totalCost;

    // Gerar número da fatura
    const date = new Date();
    const year = date.getFullYear();
    const saleCount = await prisma.sale.count();
    const invoiceNumber = `FT-${year}-${String(saleCount + 1).padStart(4, '0')}`;

    // Criar venda em transação
    const sale = await prisma.$transaction(async (prisma) => {
      const newSale = await prisma.sale.create({
        data: {
          invoiceNumber,
          customerName: customerName || 'Consumidor Final',
          total,
          totalCost,
          profit,
          userId
        }
      });

      for (const item of itemsWithCost) {
        await prisma.saleItem.create({
          data: {
            saleId: newSale.id,
            productId: item.productId,
            productName: item.productName,
            purchasePrice: item.purchasePrice,
            price: item.price,
            quantity: item.quantity,
            subtotal: item.subtotal,
            cost: item.cost,
            profit: item.profit
          }
        });

        await prisma.product.update({
          where: { id: item.productId },
          data: { quantity: { decrement: item.quantity } }
        });
      }

      return newSale;
    });

    // Gerar PDF A5
    const pdfBuffer = await generateInvoiceA5(sale.id);

    res.status(201).json({
      sale,
      pdf: pdfBuffer.toString('base64')
    });
  } catch (error) {
    console.error('Erro ao criar venda:', error);
    res.status(500).json({ error: 'Erro ao criar venda' });
  }
});

// Listar vendas
router.get('/', async (req, res) => {
  try {
    const { startDate, endDate, userId } = req.query;
    
    let where = {};
    
    if (req.user.role === 'PHARMACIST') {
      where.userId = req.user.id;
    } else if (userId) {
      where.userId = parseInt(userId);
    }
    
    if (startDate && endDate) {
      where.createdAt = {
        gte: new Date(startDate),
        lte: new Date(endDate)
      };
    }

    const sales = await prisma.sale.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true } },
        items: {
          select: {
            id: true,
            productName: true,
            price: true,
            quantity: true,
            subtotal: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Ocultar lucros para farmacêuticos
    if (req.user.role !== 'ADMIN') {
      const sanitizedSales = sales.map(sale => {
        const { totalCost, profit, ...rest } = sale;
        return rest;
      });
      return res.json(sanitizedSales);
    }

    res.json(sales);
  } catch (error) {
    console.error('Erro ao listar vendas:', error);
    res.status(500).json({ error: 'Erro ao listar vendas' });
  }
});

// Ranking de vendedores
router.get('/ranking/sellers', async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Acesso restrito a administradores' });
    }

    const { startDate, endDate } = req.query;
    
    let where = {};
    if (startDate && endDate) {
      where.createdAt = {
        gte: new Date(startDate),
        lte: new Date(endDate)
      };
    }

    const ranking = await prisma.sale.groupBy({
      by: ['userId'],
      where,
      _sum: {
        total: true,
        profit: true
      },
      _count: { id: true }
    });

    const usersWithDetails = await Promise.all(
      ranking.map(async (item) => {
        const user = await prisma.user.findUnique({
          where: { id: item.userId },
          select: { id: true, name: true, email: true, role: true }
        });
        
        return {
          userId: item.userId,
          userName: user?.name || 'Desconhecido',
          userEmail: user?.email || '',
          totalSales: item._sum.total || 0,
          totalProfit: item._sum.profit || 0,
          totalTransactions: item._count.id || 0,
          averageTicket: item._count.id > 0 
            ? (item._sum.total / item._count.id) 
            : 0
        };
      })
    );

    usersWithDetails.sort((a, b) => b.totalSales - a.totalSales);
    res.json(usersWithDetails);
  } catch (error) {
    console.error('Erro ao gerar ranking:', error);
    res.status(500).json({ error: 'Erro ao gerar ranking de vendedores' });
  }
});

// Gerar PDF A5
async function generateInvoiceA5(saleId) {
  return new Promise(async (resolve, reject) => {
    try {
      const sale = await prisma.sale.findUnique({
        where: { id: saleId },
        include: {
          items: true,
          user: true
        }
      });

      // A5: 148 x 210 mm (419.53 x 595.28 points)
      const doc = new PDFDocument({ 
        size: 'A5',
        margin: 20,
        layout: 'portrait'
      });
      
      const buffers = [];
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => {
        const pdfData = Buffer.concat(buffers);
        resolve(pdfData);
      });

      // Cabeçalho compacto
      doc.fontSize(14).font('Helvetica-Bold')
         .text('Farmácia Tchinossole', { align: 'center' });
      doc.fontSize(7).font('Helvetica')
         .text('Sua Saúde em Primeiro Lugar', { align: 'center' });
      doc.moveDown(0.3);
      
      // Linha decorativa
      doc.moveTo(20, doc.y).lineTo(128, doc.y).stroke();
      doc.moveDown(0.3);
      
      // Informações da fatura
      doc.fontSize(9).font('Helvetica-Bold')
         .text(`FATURA ${sale.invoiceNumber}`);
      doc.fontSize(7).font('Helvetica');
      doc.text(`Data: ${format(new Date(sale.createdAt), "dd/MM/yyyy HH:mm")}`);
      doc.text(`Cliente: ${sale.customerName}`);
      doc.text(`Atendente: ${sale.user.name}`);
      doc.moveDown(0.3);

      // Cabeçalho da tabela
      doc.moveTo(20, doc.y).lineTo(128, doc.y).stroke();
      doc.fontSize(7).font('Helvetica-Bold');
      
      const tableTop = doc.y + 3;
      doc.text('Produto', 20, tableTop, { width: 55 });
      doc.text('Qtd', 75, tableTop, { width: 15, align: 'center' });
      doc.text('Preço', 90, tableTop, { width: 20, align: 'right' });
      doc.text('Total', 110, tableTop, { width: 18, align: 'right' });
      
      doc.moveDown(0.3);
      doc.moveTo(20, doc.y).lineTo(128, doc.y).stroke();
      
      // Itens
      doc.fontSize(7).font('Helvetica');
      let yPos = doc.y + 3;
      
      for (const item of sale.items) {
        // Verificar se precisa de nova página
        if (yPos > 175) {
          doc.addPage({ size: 'A5', margin: 20 });
          yPos = 20;
        }
        
        doc.text(item.productName, 20, yPos, { width: 55 });
        doc.text(item.quantity.toString(), 75, yPos, { width: 15, align: 'center' });
        doc.text(`${item.price.toFixed(2)}`, 90, yPos, { width: 20, align: 'right' });
        doc.text(`${item.subtotal.toFixed(2)}`, 110, yPos, { width: 18, align: 'right' });
        
        yPos += 12;
        doc.y = yPos;
      }

      // Total
      doc.moveDown(0.5);
      doc.moveTo(20, doc.y).lineTo(128, doc.y).stroke();
      doc.moveDown(0.3);
      
      doc.fontSize(10).font('Helvetica-Bold');
      doc.text(`TOTAL: ${sale.total.toFixed(2)} Kz`, 20, doc.y, { align: 'right' });

      // Rodapé
      const bottomY = Math.max(doc.y + 10, 185);
      doc.y = bottomY;
      
      doc.moveTo(20, doc.y).lineTo(128, doc.y).stroke();
      doc.moveDown(0.3);
      
      doc.fontSize(6).font('Helvetica');
      doc.text('Obrigado pela preferência!', { align: 'center' });
      doc.text('Farmácia Tchinossole - Luanda, Angola', { align: 'center' });
      doc.text('Tel: +244 923 456 789', { align: 'center' });

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = router;