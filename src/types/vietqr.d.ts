declare module "vietqr" {
  export interface GenerateVietQrInput {
    accountNo: string;
    accountName: string;
    acqId: string;
    amount?: number | string;
    addInfo?: string;
    template?: "qr_only" | "text" | string;
    media?: "png" | "jpg" | "jpeg" | "svg";
  }

  export interface GenerateVietQrResult {
    code: string;
    desc: string;
    data?: {
      acqId: string;
      accountName: string;
      qrCode: string;
      qrDataURL: string | null;
    };
  }

  export function generateQR(input: GenerateVietQrInput): Promise<GenerateVietQrResult>;
  export function genQRText(input: Pick<GenerateVietQrInput, "acqId" | "accountNo" | "amount" | "addInfo">): string;
  export function findBank(id: string): { code: string; shortName: string } | undefined;
}
