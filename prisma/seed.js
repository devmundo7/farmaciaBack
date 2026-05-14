const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  // Criar usuário admin
  const adminPassword = await bcrypt.hash('loures0707', 10);
  const admin = await prisma.user.create({
    data: {
      name: 'Administrador',
      email: 'admin@farmacia.co.ao',
      password: adminPassword,
      role: 'ADMIN'
    }
  });

  // Criar usuário farmacêutico
  const pharmacistPassword = await bcrypt.hash('farma123', 10);
  const pharmacist = await prisma.user.create({
    data: {
      name: 'Farmacêutico',
      email: 'farma@farmacia.co.ao',
      password: pharmacistPassword,
      role: 'PHARMACIST'
    }
  });

  // Criar fornecedores
  const supplier1 = await prisma.supplier.create({
    data: {
      name: 'MedSupply Angola',
      phone: '+244 923 456 789',
      email: 'medsupply@email.co.ao',
      address: 'Luanda, Angola'
    }
  });

  const supplier2 = await prisma.supplier.create({
    data: {
      name: 'Farmácia Central',
      phone: '+244 912 345 678',
      email: 'farmacia.central@email.co.ao',
      address: 'Huambo, Angola'
    }
  });

  // Criar produtos com preço de compra
  const products = [
    {
      code: 'MED-001',
      name: 'Paracetamol 500mg',
      description: 'Analgésico e antipirético',
      purchasePrice: 350.00,
      price: 500.00,
      quantity: 100,
      minStock: 20,
      expirationDate: new Date('2027-12-31'),
      supplierId: supplier1.id
    },
    {
      code: 'MED-002',
      name: 'Amoxicilina 250mg',
      description: 'Antibiótico de amplo espectro',
      purchasePrice: 850.00,
      price: 1200.00,
      quantity: 50,
      minStock: 10,
      expirationDate: new Date('2026-06-30'),
      supplierId: supplier1.id
    },
    {
      code: 'MED-003',
      name: 'Ibuprofeno 400mg',
      description: 'Anti-inflamatório não esteroidal',
      purchasePrice: 500.00,
      price: 800.00,
      quantity: 75,
      minStock: 15,
      expirationDate: new Date('2027-03-15'),
      supplierId: supplier2.id
    },
    {
      code: 'MED-004',
      name: 'Omeprazol 20mg',
      description: 'Inibidor da bomba de prótons',
      purchasePrice: 1000.00,
      price: 1500.00,
      quantity: 30,
      minStock: 10,
      expirationDate: new Date('2026-09-30'),
      supplierId: supplier2.id
    },
    {
      code: 'MED-005',
      name: 'Dipirona Sódica 500mg',
      description: 'Analgésico e antitérmico',
      purchasePrice: 200.00,
      price: 350.00,
      quantity: 200,
      minStock: 30,
      expirationDate: new Date('2028-01-31'),
      supplierId: supplier1.id
    }
  ];

  for (const product of products) {
    await prisma.product.create({ data: product });
  }

  console.log('Seed concluído com sucesso!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });