import { publicUserSelect } from "../common/sanitize";

export const srInclude={requester:{select:{id:true,firstName:true,lastName:true,email:true}},approver:{select:{id:true,firstName:true,lastName:true}},assignee:{select:{id:true,firstName:true,lastName:true}},team:true,catalogItem:{select:{id:true,name:true}},approvals:{include:{approver:{select:publicUserSelect}}}};
