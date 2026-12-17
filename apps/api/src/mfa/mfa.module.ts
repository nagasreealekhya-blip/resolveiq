import { Module } from "@nestjs/common";
import { MfaController } from "./mfa.controller";
import { MfaService } from "./mfa.service";
import { MfaCryptoService } from "./mfa-crypto.service";

@Module({ controllers: [MfaController], providers: [MfaService, MfaCryptoService], exports: [MfaService] })
export class MfaModule {}
