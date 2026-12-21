import {canDocumentAction} from "@/lib/document-permissions";
import {NextResponse} from "next/server";
import {loadPayslip} from "@/lib/payroll/payslip-document";
import {renderPayslipPdf} from "@/lib/pdf/payslip";
import {pdfHttpResponse} from "@/lib/pdf/http-response";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 try{const {id}=await params;const result=await loadPayslip(id);if(!result)return new NextResponse("Bulletin introuvable",{status:404});
 const search=new URL(request.url).searchParams;
 const printRequested=search.get("print")==="1";
 const downloadRequested=!printRequested&&search.get("download")==="1";
 const permission=printRequested?"documents.print":"documents.export";
 if(!(await canDocumentAction(result.ctx,permission,"payslip")))return new NextResponse("Accès interdit",{status:403});
 const pdf=await renderPayslipPdf(result.data);
 return pdfHttpResponse(pdf,result.data.number,downloadRequested?"attachment":"inline");
 }catch(e){console.error("Payslip PDF failed",e);return new NextResponse("Document indisponible",{status:500})}
}
