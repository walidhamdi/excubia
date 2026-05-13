import { Test, TestingModule } from '@nestjs/testing';
import { MqttGatewayService } from './mqtt-gateway.service';

describe('MqttGatewayService', () => {
  let service: MqttGatewayService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [MqttGatewayService],
    }).compile();

    service = module.get<MqttGatewayService>(MqttGatewayService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
