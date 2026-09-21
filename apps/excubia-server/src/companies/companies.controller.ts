import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { CompaniesService, type CreateCompanyDto } from './companies.service';
import { ValidatedBody } from '../common/validation.pipe';
import { createCompanySchema, updateCompanySchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

/**
 * SUPER_ADMIN only, at the class level: creating tenants is the platform
 * owner's privilege and nothing here should ever be reachable by a factory
 * account, including future routes added to this controller.
 */
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @RequirePermission('company:read')
  @Get()
  findAll() {
    return this.companiesService.findAll();
  }

  @RequirePermission('company:read')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.companiesService.findOne(id);
  }

  @RequirePermission('company:create')
  @Post()
  create(@ValidatedBody(createCompanySchema) data: CreateCompanyDto) {
    return this.companiesService.create(data);
  }

  @RequirePermission('company:update')
  @Put(':id')
  update(
    @Param('id') id: string,
    @ValidatedBody(updateCompanySchema) data: { name?: string; isActive?: boolean },
  ) {
    return this.companiesService.update(id, data);
  }

  @RequirePermission('company:rotate-enrollment-token')
  @Post(':id/rotate-enrollment-token')
  rotateEnrollmentToken(@Param('id') id: string) {
    return this.companiesService.rotateEnrollmentToken(id);
  }
}
