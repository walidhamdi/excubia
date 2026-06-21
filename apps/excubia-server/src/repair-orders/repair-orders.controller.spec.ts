import { Test, TestingModule } from '@nestjs/testing';
import { RepairOrdersController } from './repair-orders.controller';

describe('RepairOrdersController', () => {
  let controller: RepairOrdersController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RepairOrdersController],
    }).compile();

    controller = module.get<RepairOrdersController>(RepairOrdersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
