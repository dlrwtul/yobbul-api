import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as nodemailer from 'nodemailer';
import { randomBytes } from 'crypto';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  console.log('🌱 Seeding Yobbul database...');

  // ─── Clients ───────────────────────────────────────────
  const [client1, client2, client3] = await Promise.all([
    prisma.user.upsert({
      where: { phone: '+221771000001' },
      update: {},
      create: {
        phone: '+221771000001',
        email: 'amadou.diallo@email.com',
        firstName: 'Amadou',
        lastName: 'Diallo',
        isVerified: true,
        yobbulCredits: 5000,
        preferredLang: 'fr',
        roles: ['client'],
      },
    }),
    prisma.user.upsert({
      where: { phone: '+221772000002' },
      update: {},
      create: {
        phone: '+221772000002',
        email: 'fatou.ndiaye@email.com',
        firstName: 'Fatou',
        lastName: 'Ndiaye',
        isVerified: true,
        yobbulCredits: 2500,
        preferredLang: 'fr',
        roles: ['client'],
      },
    }),
    prisma.user.upsert({
      where: { phone: '+221773000003' },
      update: {},
      create: {
        phone: '+221773000003',
        email: 'oumar.sow@email.com',
        firstName: 'Oumar',
        lastName: 'Sow',
        isVerified: true,
        yobbulCredits: 0,
        preferredLang: 'wo',
        roles: ['client'],
      },
    }),
  ]);
  console.log(`✅ 3 clients créés`);

  // ─── Livreurs ──────────────────────────────────────────
  const [driverUser1, driverUser2] = await Promise.all([
    prisma.user.upsert({
      where: { phone: '+221774000004' },
      update: {},
      create: {
        phone: '+221774000004',
        email: 'ibrahima.mbaye@email.com',
        firstName: 'Ibrahima',
        lastName: 'Mbaye',
        isVerified: true,
        preferredLang: 'fr',
        roles: ['driver'],
      },
    }),
    prisma.user.upsert({
      where: { phone: '+221775000005' },
      update: {},
      create: {
        phone: '+221775000005',
        email: 'moussa.fall@email.com',
        firstName: 'Moussa',
        lastName: 'Fall',
        isVerified: true,
        preferredLang: 'fr',
        roles: ['driver'],
      },
    }),
  ]);

  const [driver1, driver2] = await Promise.all([
    prisma.driver.upsert({
      where: { userId: driverUser1.id },
      update: {},
      create: {
        userId: driverUser1.id,
        status: 'active',
        vehicleType: 'moto',
        vehiclePlate: 'DK-2024-AA',
        rating: 4.8,
        totalDeliveries: 312,
        completionRate: 97.5,
        acceptanceRate: 88.0,
        punctualityScore: 94.2,
        level: 'gold',
        isOnline: true,
        currentLat: 14.6928,
        currentLng: -17.4467,
        commissionRate: 18.0,
        kycDocument: {
          create: {
            status: 'approved',
            kycScore: 96.5,
            reviewedAt: new Date(),
          },
        },
      },
    }),
    prisma.driver.upsert({
      where: { userId: driverUser2.id },
      update: {},
      create: {
        userId: driverUser2.id,
        status: 'active',
        vehicleType: 'moto',
        vehiclePlate: 'DK-2023-BB',
        rating: 4.6,
        totalDeliveries: 87,
        completionRate: 93.1,
        acceptanceRate: 82.0,
        punctualityScore: 89.0,
        level: 'silver',
        isOnline: true,
        currentLat: 14.7206,
        currentLng: -17.4688,
        commissionRate: 20.0,
        kycDocument: {
          create: {
            status: 'approved',
            kycScore: 91.0,
            reviewedAt: new Date(),
          },
        },
      },
    }),
  ]);
  console.log(`✅ 2 livreurs actifs créés`);

  // ─── Commandes ─────────────────────────────────────────
  const now = new Date();
  const minus = (min: number) => new Date(now.getTime() - min * 60 * 1000);

  const orders = await Promise.all([
    // Commande DELIVERED
    prisma.order.upsert({
      where: { id: 'seed-order-001' },
      update: {},
      create: {
        id: 'seed-order-001',
        clientId: client1.id,
        driverId: driver1.id,
        status: 'delivered',
        pickupAddress: '12 Rue Carnot, Plateau, Dakar',
        pickupLat: 14.6928,
        pickupLng: -17.4467,
        dropoffAddress: 'Keur Massar, Dakar',
        dropoffLat: 14.7706,
        dropoffLng: -17.3272,
        packageType: 'standard',
        weightRange: 'lt1to5',
        distanceKm: 8.4,
        basePrice: 2500,
        surgeMultiplier: 1.0,
        finalPrice: 2500,
        paymentMethod: 'wave',
        paymentStatus: 'paid',
        etaMinutes: 22,
        clientRating: 5,
        driverRating: 5,
        createdAt: minus(90),
        assignedAt: minus(89),
        collectedAt: minus(75),
        deliveredAt: minus(52),
      },
    }),

    // Commande DELIVERING (en cours)
    prisma.order.upsert({
      where: { id: 'seed-order-002' },
      update: {},
      create: {
        id: 'seed-order-002',
        clientId: client2.id,
        driverId: driver2.id,
        status: 'delivering',
        pickupAddress: 'Marché Sandaga, Dakar',
        pickupLat: 14.6872,
        pickupLng: -17.4399,
        dropoffAddress: 'Almadies, Dakar',
        dropoffLat: 14.7411,
        dropoffLng: -17.5119,
        packageType: 'food',
        weightRange: 'lt1',
        specialInstructions: 'Ne pas retourner — plats chauds',
        distanceKm: 12.1,
        basePrice: 3200,
        surgeMultiplier: 1.2,
        finalPrice: 3840,
        paymentMethod: 'orange_money',
        paymentStatus: 'paid',
        etaMinutes: 15,
        createdAt: minus(35),
        assignedAt: minus(34),
        collectedAt: minus(20),
      },
    }),

    // Commande ASSIGNED (livreur en route vers collecte)
    prisma.order.upsert({
      where: { id: 'seed-order-003' },
      update: {},
      create: {
        id: 'seed-order-003',
        clientId: client3.id,
        driverId: driver1.id,
        status: 'assigned',
        pickupAddress: 'Point E, Dakar',
        pickupLat: 14.6967,
        pickupLng: -17.4617,
        dropoffAddress: 'Parcelles Assainies, Dakar',
        dropoffLat: 14.7567,
        dropoffLng: -17.4317,
        packageType: 'document',
        weightRange: 'lt1',
        distanceKm: 7.3,
        basePrice: 2000,
        surgeMultiplier: 1.0,
        finalPrice: 2000,
        paymentMethod: 'cash',
        paymentStatus: 'pending',
        etaMinutes: 18,
        createdAt: minus(5),
        assignedAt: minus(4),
      },
    }),

    // Commande CANCELLED
    prisma.order.upsert({
      where: { id: 'seed-order-004' },
      update: {},
      create: {
        id: 'seed-order-004',
        clientId: client1.id,
        status: 'cancelled',
        pickupAddress: 'Sacré-Cœur 3, Dakar',
        pickupLat: 14.7167,
        pickupLng: -17.4714,
        dropoffAddress: 'Ouakam, Dakar',
        dropoffLat: 14.7311,
        dropoffLng: -17.4978,
        packageType: 'fragile',
        weightRange: 'lt1to5',
        distanceKm: 4.2,
        basePrice: 1800,
        surgeMultiplier: 1.0,
        finalPrice: 1800,
        paymentMethod: 'card',
        paymentStatus: 'refunded',
        cancelledBy: 'client',
        cancelReason: 'Changement de plan',
        createdAt: minus(180),
      },
    }),

    // Commande PENDING (en attente de livreur)
    prisma.order.upsert({
      where: { id: 'seed-order-005' },
      update: {},
      create: {
        id: 'seed-order-005',
        clientId: client2.id,
        status: 'searching',
        pickupAddress: 'UCAD, Dakar',
        pickupLat: 14.6931,
        pickupLng: -17.4672,
        dropoffAddress: 'Yoff, Dakar',
        dropoffLat: 14.7578,
        dropoffLng: -17.4947,
        packageType: 'standard',
        weightRange: 'lt5to15',
        distanceKm: 9.8,
        basePrice: 2800,
        surgeMultiplier: 1.5,
        finalPrice: 4200,
        paymentMethod: 'wave',
        paymentStatus: 'pending',
        etaMinutes: 25,
        createdAt: minus(2),
      },
    }),
  ]);
  console.log(`✅ 5 commandes créées (delivered, delivering, assigned, cancelled, searching)`);

  // ─── Paiements pour les commandes payées ───────────────
  await Promise.all([
    prisma.payment.upsert({
      where: { orderId: 'seed-order-001' },
      update: {},
      create: {
        orderId: 'seed-order-001',
        clientId: client1.id,
        amount: 2500,
        method: 'wave',
        status: 'completed',
        externalRef: 'WAVE-TXN-001234',
      },
    }),
    prisma.payment.upsert({
      where: { orderId: 'seed-order-002' },
      update: {},
      create: {
        orderId: 'seed-order-002',
        clientId: client2.id,
        amount: 3840,
        method: 'orange_money',
        status: 'completed',
        externalRef: 'OM-TXN-005678',
      },
    }),
  ]);
  console.log(`✅ 2 paiements enregistrés`);

  // ─── Gain livreur pour commande livrée ─────────────────
  await prisma.driverEarning.upsert({
    where: { orderId: 'seed-order-001' },
    update: {},
    create: {
      driverId: driver1.id,
      orderId: 'seed-order-001',
      grossAmount: 2500,
      commission: 450,
      netAmount: 2050,
      isPaid: true,
      paidAt: minus(48),
    },
  });
  console.log(`✅ 1 gain livreur enregistré`);

  // ─── Promo code de démo ────────────────────────────────
  await prisma.promoCode.upsert({
    where: { code: 'YOBBUL2025' },
    update: {},
    create: {
      code: 'YOBBUL2025',
      description: 'Code de lancement — 50% sur la première livraison',
      discountType: 'percentage',
      discountValue: 50,
      minOrderAmount: 1500,
      maxUsages: 1000,
      validFrom: new Date('2025-01-01'),
      validUntil: new Date('2025-12-31'),
      isActive: true,
      createdBy: 'system',
    },
  });
  console.log(`✅ 1 code promo créé (YOBBUL2025)`);

  // ─── Super Admin ───────────────────────────────────────
  const SUPER_ADMIN_EMAIL = 'dibrahimalang@gmail.com';
  const ADMIN_PANEL_URL = process.env.ADMIN_PANEL_URL ?? 'http://localhost:5173';

  const superAdmin = await prisma.adminUser.upsert({
    where: { email: SUPER_ADMIN_EMAIL },
    update: {},
    create: {
      email: SUPER_ADMIN_EMAIL,
      name: 'Ibrahima Lang',
      role: 'super_admin',
    },
  });

  // Delete any existing set_password token and create a fresh one
  await prisma.adminToken.deleteMany({
    where: { adminId: superAdmin.id, type: 'set_password' },
  });

  const inviteToken = randomBytes(32).toString('hex');
  await prisma.adminToken.create({
    data: {
      adminId: superAdmin.id,
      token: inviteToken,
      type: 'set_password',
      expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
    },
  });

  const setPasswordUrl = `${ADMIN_PANEL_URL}/auth/set-password?token=${inviteToken}`;
  await sendInviteEmail(SUPER_ADMIN_EMAIL, 'Ibrahima Lang', setPasswordUrl);
  console.log(`✅ Super admin créé : ${SUPER_ADMIN_EMAIL}`);
  console.log(`   → Invitation envoyée — lien : ${setPasswordUrl}`);

  console.log('\n🎉 Seed terminé avec succès !');
  console.log(`   → 3 clients, 2 livreurs actifs, 5 commandes, 2 paiements, 1 super admin`);
}

async function sendInviteEmail(to: string, name: string, setPasswordUrl: string): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? 'localhost',
    port: Number(process.env.SMTP_PORT ?? 1025),
    secure: false,
    ignoreTLS: true,
  });
  await transporter.sendMail({
    from: '"Yobbul" <noreply@yobbul.com>',
    to,
    subject: 'Bienvenue sur Yobbul Admin — Créez votre mot de passe',
    html: `<!DOCTYPE html><html><body style="font-family:sans-serif;background:#f5f5f0;padding:40px 20px">
<div style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08)">
  <div style="background:linear-gradient(135deg,#1a1a2e,#0f3460);padding:32px 40px;text-align:center">
    <span style="color:#fff;font-size:22px;font-weight:700">Yobbul Admin</span>
  </div>
  <div style="padding:36px 40px">
    <h2 style="margin:0 0 12px;color:#1a1a2e">Bienvenue, ${name} 👋</h2>
    <p style="color:#555;line-height:1.6;margin:0 0 24px">Votre compte super-administrateur est prêt. Cliquez ci-dessous pour définir votre mot de passe :</p>
    <a href="${setPasswordUrl}" style="display:inline-block;background:#e94560;color:#fff;text-decoration:none;padding:13px 28px;border-radius:8px;font-weight:600;font-size:15px">Créer mon mot de passe →</a>
    <p style="margin:24px 0 0;color:#aaa;font-size:12px">Lien valable 72 h : <a href="${setPasswordUrl}" style="color:#e94560">${setPasswordUrl}</a></p>
  </div>
</div></body></html>`,
  });
}

main()
  .catch((e) => {
    console.error('❌ Erreur seed:', e);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
