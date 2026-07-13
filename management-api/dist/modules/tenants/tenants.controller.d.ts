import { TenantsService } from './tenants.service';
import { CreateTenantDto, UpdateTenantDto } from './dto/create-tenant.dto';
export declare class TenantsController {
    private service;
    constructor(service: TenantsService);
    create(dto: CreateTenantDto): Promise<{
        message: string;
        data: {
            name: string;
            address: string | null;
            id: string;
            createdAt: Date;
            updatedAt: Date;
        };
    }>;
    findAll(): Promise<{
        data: {
            name: string;
            address: string | null;
            id: string;
            createdAt: Date;
            updatedAt: Date;
        }[];
        total: number;
    }>;
    findById(id: string): Promise<{
        message: string;
        data: {
            name: string;
            address: string | null;
            id: string;
            createdAt: Date;
            updatedAt: Date;
        };
    }>;
    update(id: string, dto: UpdateTenantDto): Promise<{
        message: string;
        data: {
            name: string;
            address: string | null;
            id: string;
            createdAt: Date;
            updatedAt: Date;
        };
    }>;
}
