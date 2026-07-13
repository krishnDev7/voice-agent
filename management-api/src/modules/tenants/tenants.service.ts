import { Injectable, NotFoundException, InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTenantDto, UpdateTenantDto } from './dto/create-tenant.dto';

@Injectable()
export class TenantsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateTenantDto) {
    return this.prisma.organization.create({ data: dto });
  }

  async findAll() {
    const [data, total] = await this.prisma.$transaction([
      this.prisma.organization.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.organization.count(),
    ]);
    return { data, total };
  }

  async findById(id: string) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw new NotFoundException(`Organization ${id} not found`);
    return org;
  }

  async update(id: string, dto: UpdateTenantDto) {
    await this.findById(id);
    return this.prisma.organization.update({ where: { id }, data: dto });
  }
}
