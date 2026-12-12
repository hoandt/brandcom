import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";
import { PRODUCT_PROMOTION_CODE } from "@/lib/product-promotion";
import styles from "./promotions-guide.module.css";

export const metadata: Metadata = {
  title: "Promotions training guide",
  robots: { index: false, follow: false },
};

export default async function PromotionsGuidePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const adminPath = `/${locale}/admin`;
  const session = await auth();

  if (!session?.user) {
    const callbackUrl = encodeURIComponent(`${adminPath}/promotions-guide`);
    redirect(`${adminPath}/login?callbackUrl=${callbackUrl}`);
  }

  if (!isAdminEmail(session.user.email)) {
    redirect(`${adminPath}/unauthorized`);
  }

  return (
    <article className={styles.guide} lang="en" aria-labelledby="promotions-guide-title">
      <header>
        <a className={styles.skipLink} href="#vouchers">Skip to the instructions</a>
        <Link className={styles.back} href={`${adminPath}/discounts`}>Back to Discounts</Link>
        <p className={styles.brand}>Auria Bare · Operations training</p>
        <h1 id="promotions-guide-title">Promotions guide</h1>
        <p className={styles.intro}>Set up a promotion in Auria Admin, then run the checkout exercise before launch.</p>
        <nav aria-labelledby="contents-heading">
          <p id="contents-heading"><strong>On this page</strong></p>
          <ul role="list">
            <li><a href="#vouchers">Cart and shipping vouchers</a></li>
            <li><a href="#countdown">Product countdown</a></li>
            <li><a href="#payment">Payment offers</a></li>
            <li><a href="#bundles">Bundles and gifts</a></li>
            <li><a href="#launch">Launch checklist</a></li>
          </ul>
        </nav>
      </header>

      <section id="vouchers" tabIndex={-1} aria-labelledby="vouchers-heading">
        <h2 id="vouchers-heading">1. Create a cart or shipping voucher</h2>
        <p className={styles.path}>
          <Link href={`${adminPath}/discounts/new`}>Discounts → Add Voucher</Link>
        </p>
        <ol>
          <li>Enter a <strong>Voucher Name</strong> and a unique <strong>Voucher Code</strong>, such as <code>SHIP150</code>.</li>
          <li>Choose the <strong>Discount Target (Scope)</strong> and <strong>Benefit Type</strong> for your offer.</li>
        </ol>
        <dl className={styles.offerTypes}>
          <div>
            <dt>10% off merchandise</dt>
            <dd><strong>Cart Subtotal → Percentage Discount</strong>. Enter <code>10</code> and set a cap if needed.</dd>
          </div>
          <div>
            <dt>20.000 ₫ off merchandise</dt>
            <dd><strong>Cart Subtotal → Fixed Amount Discount</strong>. Enter <code>20000</code>.</dd>
          </div>
          <div>
            <dt>Free shipping</dt>
            <dd><strong>Shipping Fee → Free Shipping</strong>.</dd>
          </div>
          <div>
            <dt>15.000 ₫ off shipping</dt>
            <dd><strong>Shipping Fee → Fixed Shipping Discount</strong>. Enter <code>15000</code>.</dd>
          </div>
        </dl>
        <ol start={3}>
          <li>Set <strong>Min Order Subtotal</strong>, <strong>Starts At</strong>, <strong>Ends At</strong>, and any <strong>Total Usage Limit</strong>. The minimum is based on merchandise before shipping and discounts.</li>
          <li>Choose <strong>All products</strong> for live codes. Ask engineering to check product-only offers before launch. Checkout can reject <strong>Specific products</strong> vouchers on eligible carts.</li>
          <li>Turn on <strong>Can use together</strong> for approved combinations. Shoppers can enter up to three codes if each allows combining.</li>
          <li>Save as <strong>Draft (Inactive)</strong>. After review, set <strong>Active</strong> and select <strong>Save Voucher</strong>. A scheduled offer becomes usable at its start time.</li>
        </ol>
        <div className={styles.note}>
          <p><strong>Dates use your device’s time zone.</strong> Set it to Vietnam time (UTC+7). Re-enter both dates and times whenever you edit a voucher because the editor can prefill UTC. For a 21:00 Vietnam deadline, enter <strong>21:00</strong> and check the timer.</p>
        </div>
      </section>

      <section id="countdown" tabIndex={-1} aria-labelledby="countdown-heading">
        <h2 id="countdown-heading">2. Add a product-page countdown</h2>
        <p className={styles.path}>
          <Link href={`${adminPath}/components/${PRODUCT_PROMOTION_CODE}`}>Components → Product Page Promotions</Link>
        </p>
        <ol>
          <li>Save a voucher with an <strong>Ends At</strong> date in <strong>Discounts</strong>.</li>
          <li>Under <strong>Product overrides</strong>, open the product or select <strong>Add product override</strong>. Paste the URL text after <code>{`/${locale}/products/`}</code> into <strong>Product slug</strong>.</li>
          <li>Set <strong>Promotion layout</strong> to <strong>On</strong>. Fill in <strong>Voucher code for the offer countdown</strong>.</li>
          <li>Keep <strong>Active (Visible in Storefront)</strong> checked and select <strong>Save Changes</strong>.</li>
        </ol>
        <p>The timer counts down to <strong>Ends At</strong> while the voucher is active, eligible for that product, within its scheduled dates, and has uses left.</p>
        <p><strong>Where it appears.</strong> Use <strong>Shared settings</strong> for all eligible pages. A product override controls the display for one product. Shoppers can still redeem an <strong>All products</strong> voucher on any qualifying cart.</p>
        <p><strong>How to stop it.</strong> Select <strong>Hide</strong> on the countdown field to remove one product’s timer. Select <strong>Pause</strong> in <strong>Discounts</strong> to stop shoppers using the voucher.</p>
      </section>

      <section id="payment" tabIndex={-1} aria-labelledby="payment-heading">
        <h2 id="payment-heading">3. Create an automatic payment offer</h2>
        <p className={styles.path}>
          <Link href={`${adminPath}/discounts/new`}>Discounts → Add Voucher</Link>
        </p>
        <ol>
          <li>Under <strong>Discount Target (Scope)</strong>, choose <strong>Payment Method (Online/QR vs COD)</strong>.</li>
          <li>Set <strong>Payment Method Target</strong> to <strong>All Online / QR Payments (Non-COD)</strong> or <strong>Cash on Delivery (COD)</strong>. Keep <strong>Apply automatically</strong> checked.</li>
          <li>Set the benefit, minimum subtotal, dates, and a unique voucher code. After review, set <strong>Active</strong> and select <strong>Save Voucher</strong>.</li>
          <li>Test checkout by selecting the matching payment method. Run one offer per method. <strong>VNPAY / VietQR</strong> overlaps with <strong>All Online / QR Payments</strong>.</li>
        </ol>
        <div className={styles.note}>
          <p><strong>Verify the amount charged.</strong> Use a voucher in <strong>Discounts</strong> for live offers. The <strong>Settings → Payment discount</strong> toggle can change the preview while leaving the saved order total unchanged. Compare checkout, the saved order, and the payment amount.</p>
          <p><strong>Check combinations and limits.</strong> Automatic offers can combine with entered codes. The system currently skips counting automatic redemptions. Ask engineering to verify any per-customer limit before advertising it.</p>
        </div>
      </section>

      <section id="bundles" tabIndex={-1} aria-labelledby="bundles-heading">
        <h2 id="bundles-heading">4. Set bundle prices and gifts</h2>
        <p className={styles.path}>
          <Link href={`${adminPath}/products`}>Products</Link> → Edit → Variants
        </p>
        <p><strong>Set the price.</strong> Enter the price on each variant, such as <span lang="vi">1 CẶP</span>, <span lang="vi">2 CẶP</span>, and <span lang="vi">3 CẶP</span>. Select <strong>Save Product</strong>. Check the product page price and cart total for each option.</p>
        <p><strong>Show an included gift.</strong> Ask fulfillment to confirm the gift is packed with the 3-pair SKU. Then fill in <strong>Gift already packed with the 3-pair SKU</strong> in <strong>Product Page Promotions</strong>.</p>
      </section>

      <section id="launch" tabIndex={-1} aria-labelledby="launch-heading">
        <h2 id="launch-heading">5. Run the launch checklist</h2>
        <p>Use a test environment or an approved test order. Set up <code>SHIP150</code> for free shipping and <code>QR5</code> for 5% off QR payments. Set both minimum subtotals to <strong>150.000 ₫</strong>. Link <code>SHIP150</code> to a product countdown.</p>
        <h3>Expected results</h3>
        <ul className={styles.checklist} role="list">
          <li>
            <label>
              <input type="checkbox" />
              <span><strong>149.000 ₫ cart.</strong> Both offers should be unavailable.</span>
            </label>
          </li>
          <li>
            <label>
              <input type="checkbox" />
              <span><strong>199.000 ₫ cart.</strong> Apply <code>SHIP150</code> and confirm the shipping charge is zero.</span>
            </label>
          </li>
          <li>
            <label>
              <input type="checkbox" />
              <span><strong>Payment method.</strong> Select QR and confirm a <strong>9.950 ₫</strong> discount on the 199.000 ₫ cart. Switch to COD and confirm it clears.</span>
            </label>
          </li>
          <li>
            <label>
              <input type="checkbox" />
              <span><strong>Order total and timer.</strong> Match checkout to the saved order and QR payment amount. Check the product timer on a phone and desktop.</span>
            </label>
          </li>
          <li>
            <label>
              <input type="checkbox" />
              <span><strong>Pause.</strong> Pause both vouchers and refresh. Confirm the offers clear from checkout and the linked timer disappears.</span>
            </label>
          </li>
        </ul>
      </section>
    </article>
  );
}
