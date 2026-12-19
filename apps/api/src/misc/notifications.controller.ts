import { Controller, Get, Patch, Delete, Body, Param, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { pagination, paged } from "../common/helpers";
import { UpdateNotificationPrefsDto } from "../common/dtos";

@ApiTags("notifications") @Controller("notifications") export class NotificationsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("notifications:read") async list(@Query() q:any,@CurrentUser() u:JwtUser){ const p=pagination(q); const where:any={userId:u.sub}; if(q.unread==="true") where.isRead=false; const [data,total]=await Promise.all([this.db.notification.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"}}),this.db.notification.count({where})]); return {...paged(data,total,p.page,p.limit),unread:await this.db.notification.count({where:{userId:u.sub,isRead:false}})}; }
  @Get("unread-count") @Permissions("notifications:read") async count(@CurrentUser() u:JwtUser){ return {unread:await this.db.notification.count({where:{userId:u.sub,isRead:false}})}; }
  @Patch(":id/read") @Permissions("notifications:read") async read(@Param("id") id:string,@CurrentUser() u:JwtUser){ return this.db.notification.updateMany({where:{id,userId:u.sub},data:{isRead:true,readAt:new Date()}}); }
  @Patch("read-all") @Permissions("notifications:read") async readAll(@CurrentUser() u:JwtUser){ await this.db.notification.updateMany({where:{userId:u.sub,isRead:false},data:{isRead:true,readAt:new Date()}}); return {success:true}; }
  @Get("preferences") @Permissions("notifications:read") async prefs(@CurrentUser() u:JwtUser){ const preference=await this.db.notificationPreference.findUnique({where:{userId:u.sub}}); return preference ?? {userId:u.sub,inApp:true,email:false}; }
  @Patch("preferences") @Permissions("notifications:read")
  async updatePrefs(@Body() dto:UpdateNotificationPrefsDto,@CurrentUser() u:JwtUser){ return this.db.notificationPreference.upsert({where:{userId:u.sub},update:{inApp:dto.inApp,email:dto.email,preferences:dto.preferences},create:{userId:u.sub,inApp:dto.inApp!==false,email:!!dto.email,preferences:dto.preferences}}); }
  @Delete(":id") @Permissions("notifications:read") async remove(@Param("id") id:string,@CurrentUser() u:JwtUser){ await this.db.notification.deleteMany({where:{id,userId:u.sub}}); return {success:true}; }
}
