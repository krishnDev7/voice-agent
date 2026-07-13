export declare class CreateTenantDto {
    name: string;
    address?: string;
}
declare const UpdateTenantDto_base: import("@nestjs/common").Type<Partial<CreateTenantDto>>;
export declare class UpdateTenantDto extends UpdateTenantDto_base {
}
export {};
