import {NextRequest,NextResponse} from "next/server";
import {loadPayslip} from "@/lib/payroll/payslip-document";
import {requirePermission} from "@/lib/permissions";
import {canDocumentAction} from "@/lib/document-permissions";
import {renderPayslipPdf} from "@/lib/pdf/payslip";
import {buildMimeMessage,getGmailAccess,sendGmailRaw} from "@/lib/google/gmail";
import {recordMailHistory} from "@/lib/magnibox/history";
import {isValidEmailAddress} from "@/lib/email-validation";
import {isValidPdfBuffer, sanitizePdfFilename} from "@/lib/pdf/http-response";

export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  try {
    const {id}=await params;
    const result=await loadPayslip(id);
    if(!result)return NextResponse.json({error:"Bulletin introuvable"},{status:404});

    await requirePermission(result.ctx,"payroll.manage");
    if(!(await canDocumentAction(result.ctx,"documents.export","payslip"))) {
      return NextResponse.json({error:"Export du bulletin non autorisé."},{status:403});
    }
    if(!["validated","partially_paid","paid"].includes(result.slip.status)) {
      return NextResponse.json({error:"Le bulletin doit être validé avant envoi."},{status:409});
    }

    const p=(await request.json().catch(()=>null)) as {to?:string;subject?:string;body?:string}|null;
    const to=String(p?.to||"").trim().toLowerCase();
    const subject=String(p?.subject||"").trim();
    const body=String(p?.body||"").trim();
    if(!result.email||to!==result.email.trim().toLowerCase()) {
      return NextResponse.json({error:"L'envoi est réservé à l'adresse e-mail du salarié enregistrée."},{status:403});
    }
    if(!isValidEmailAddress(to)||!subject||subject.length>180||!body||body.length>20000) {
      return NextResponse.json({error:"E-mail invalide."},{status:400});
    }

    const pdf=await renderPayslipPdf(result.data);
    if(!isValidPdfBuffer(pdf)) {
      throw new Error("Le PDF du bulletin est vide ou invalide.");
    }
    const filename=sanitizePdfFilename(result.data.number);
    const {connection,accessToken}=await getGmailAccess(result.ctx.organizationId,result.ctx.user.id);
    const sent=await sendGmailRaw(accessToken,buildMimeMessage({
      from:connection.email,to,subject,body,pdf:Buffer.from(pdf),filename
    }));
    await recordMailHistory({
      organizationId:result.ctx.organizationId,
      connectionId:connection.id,
      provider:"google",
      providerMessageId:sent.id,
      providerThreadId:sent.threadId,
      direction:"outgoing",
      fromEmail:connection.email,
      toEmails:[to],
      subject,
      snippet:body.slice(0,240),
      occurredAt:new Date().toISOString(),
      attachmentNames:[filename],
      createdBy:result.ctx.user.id
    });
    return NextResponse.json({ok:true});
  } catch(error) {
    console.error("Payslip delivery failed",error);
    const message=error instanceof Error?error.message:"Envoi impossible.";
    const status=message.includes("permission")||message.includes("non autorisé")?403:500;
    return NextResponse.json({error:status===403?message:"Envoi impossible. Vérifiez le PDF, les données du bulletin et la connexion Gmail."},{status});
  }
}
