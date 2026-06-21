import { Test, TestingModule } from '@nestjs/testing';
import { RepairOrdersService } from './repair-orders.service';

describe('RepairOrdersService', () => {
  let service: RepairOrdersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RepairOrdersService],
    }).compile();

    service = module.get<RepairOrdersService>(RepairOrdersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
