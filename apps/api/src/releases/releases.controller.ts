import { Controller, Get, Param, Query } from '@nestjs/common';
import { ReleasesService } from './releases.service';
import { ReleaseDto } from './dto/release.dto';

@Controller('releases')
export class ReleasesController {
  constructor(private readonly releasesService: ReleasesService) {}

  @Get()
  async findAll(@Query('status') status?: string) {
    return this.releasesService.findAll(status);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.releasesService.findOne(id);
  }
}