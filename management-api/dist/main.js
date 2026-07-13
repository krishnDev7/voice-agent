"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const swagger_1 = require("@nestjs/swagger");
const common_1 = require("@nestjs/common");
const app_module_1 = require("./app.module");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
    }));
    app.enableCors({ origin: '*', methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS' });
    const config = new swagger_1.DocumentBuilder()
        .setTitle('Voice Agent Management API')
        .setDescription('Plug & Play Voice Agent Platform API')
        .setVersion('1.0')
        .addApiKey({ type: 'apiKey', in: 'header', name: 'x-api-key' }, 'x-api-key')
        .build();
    swagger_1.SwaggerModule.setup('api/docs', app, () => swagger_1.SwaggerModule.createDocument(app, config));
    const port = process.env.PORT ?? 3100;
    await app.listen(port);
    console.log(`Management API running on port ${port}`);
}
bootstrap();
//# sourceMappingURL=main.js.map