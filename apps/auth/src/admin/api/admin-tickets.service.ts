import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@app/prisma';
import type { JwtPayload } from '@app/common';

@Injectable()
export class AdminTicketsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(f: any) {
    const page = f.page ? +f.page : 1;
    const limit = f.limit ? +f.limit : 50;
    const where: any = {};
    if (f.priority) where.priority = f.priority;
    if (f.status) where.status = f.status;
    if (f.type) where.type = f.type;
    if (f.agentId) where.assignedTo = f.agentId;
    if (f.search) where.subject = { contains: f.search, mode: 'insensitive' };

    const [data, total] = await Promise.all([
      this.prisma.ticket.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } } }),
      this.prisma.ticket.count({ where }),
    ]);

    const agentIds = data.map((t) => t.assignedTo).filter(Boolean) as string[];
    const agents = agentIds.length > 0 ? await this.prisma.adminUser.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } }) : [];
    const agentMap = new Map(agents.map((a) => [a.id, a.name]));

    return { data: data.map((t) => ({ id: t.id, senderId: t.senderId, senderName: t.senderId, senderType: t.senderType, subject: t.subject, type: t.type, priority: t.priority, status: t.status, assignedTo: t.assignedTo, assignedToName: t.assignedTo ? agentMap.get(t.assignedTo) || null : null, createdAt: t.createdAt.toISOString(), lastReply: t.messages[0]?.createdAt?.toISOString() || null })), total };
  }

  async urgentUnassignedCount() {
    const count = await this.prisma.ticket.count({ where: { priority: 'urgent', assignedTo: null, status: { not: 'closed' } } });
    return { count };
  }

  async getDetail(id: string) {
    const t = await this.prisma.ticket.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: 'asc' } }, actions: { orderBy: { createdAt: 'desc' } } } });
    if (!t) throw new NotFoundException('Ticket not found');
    const agentName = t.assignedTo ? (await this.prisma.adminUser.findUnique({ where: { id: t.assignedTo }, select: { name: true } }))?.name || null : null;

    return {
      id: t.id, senderId: t.senderId, senderName: t.senderId, senderType: t.senderType, subject: t.subject,
      type: t.type, priority: t.priority, status: t.status, assignedTo: t.assignedTo, assignedToName: agentName,
      createdAt: t.createdAt.toISOString(), lastReply: t.messages[t.messages.length - 1]?.createdAt?.toISOString() || null,
      messages: t.messages.map((m) => ({ id: m.id, senderName: m.senderName, senderType: m.senderType, body: m.body, internal: m.internal, createdAt: m.createdAt.toISOString() })),
      sender: { id: t.senderId, name: t.senderId, phone: '', type: t.senderType, totalTickets: 0 },
      linkedOrder: t.orderId ? { id: t.orderId, status: '', amount: 0, paymentMethod: '', pickupAddress: '', deliveryAddress: '', createdAt: '' } : null,
      actions: t.actions.map((a) => ({ id: a.id, type: a.type, description: a.description, actorName: a.actorName, createdAt: a.createdAt.toISOString() })),
    };
  }

  async reply(id: string, body: { message: string; internal?: boolean }, user: JwtPayload) {
    const msg = await this.prisma.ticketMessage.create({ data: { ticketId: id, senderName: user.email || user.sub, senderType: 'agent', body: body.message, internal: body.internal || false } });
    await this.prisma.ticket.update({ where: { id }, data: { status: 'in_progress' } });
    return { id: msg.id, senderName: msg.senderName, senderType: msg.senderType, body: msg.body, internal: msg.internal, createdAt: msg.createdAt.toISOString() };
  }

  async update(id: string, body: any) {
    const data: any = {};
    if (body.status) data.status = body.status;
    if (body.priority) data.priority = body.priority;
    return this.prisma.ticket.update({ where: { id }, data });
  }

  async assign(id: string, agentId: string) {
    return this.prisma.ticket.update({ where: { id }, data: { assignedTo: agentId } });
  }

  async escalate(id: string, note: string, user: JwtPayload) {
    await this.prisma.ticket.update({ where: { id }, data: { priority: 'urgent' } });
    await this.prisma.ticketAction.create({ data: { ticketId: id, type: 'escalate', description: note, actorName: user.email || user.sub } });
    return { success: true };
  }

  async credit(id: string, body: { amount: number; note: string }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    await this.prisma.user.update({ where: { id: ticket.senderId }, data: { yobbulCredits: { increment: body.amount } } });
    return { success: true };
  }

  async listAgents() {
    const agents = await this.prisma.adminUser.findMany({ where: { isActive: true, role: { in: ['admin', 'super_admin', 'support_agent'] } }, select: { id: true, name: true } });
    return agents;
  }

  async aiSuggestions(_body: any) {
    return { suggestions: [
      'Bonjour, merci de nous contacter. Je comprends votre frustration et je vais examiner votre dossier immediatement.',
      'Je suis desole pour ce desagrement. Apres verification, voici ce que je peux vous proposer comme solution.',
      'Merci pour votre patience. Votre demande a ete traitee et vous devriez recevoir une mise a jour sous peu.',
    ] };
  }
}
