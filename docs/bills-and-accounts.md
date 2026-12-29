# Bills and accounts

[README](../README.md)

## Bills and GST

- **Numbers**: sales are numbered `26-27/1`, `26-27/2` and so on, and start again each April. To continue your own series, type the next number on your first sale. The number of a deleted bill is not used again.
- **Tax**: a sale in your own state has CGST and SGST (UTGST in a union territory). A sale to another state has IGST. The app takes the state from **Place of supply** on the bill, and from the party when that is empty.
- **Loading charge**: it is shared over the products by amount, and taxed at the rate of each product.
- **Not registered, or in the composition scheme**: sales have no GST. A registered seller gets a bill of supply instead of a tax invoice.
- **Old bills**: a bill keeps the names, addresses and GSTINs it was made with. To replace them, open the bill and click **Use current details**.

To change how bills look, open **Bill design**.

The app does not handle reverse charge, credit notes, exports, e-invoices or e-way bills. Show a sample bill to your accountant before you use it with customers.

## Accounts

Open **Accounts**, choose a month, a quarter or a financial year, and click **Save as PDF** or **Save as Excel**. Both files have:

- the sales and purchase registers, and the payments received and paid
- a ledger for each party, and what is owed on the last day, by age
- the GST by rate and by HSN code, if you have a GSTIN
- the totals of each month, and the bill numbers that are missing

They are made only from the bills and payments in the app. Expenses, stock, cash and loans are not in them, so they are not a balance sheet and show no profit.

**Save GST return file** makes the GSTR-1 file (JSON) for the GST portal, for one month or one quarter from May 2025. It needs a GSTIN in the regular scheme. The page first lists what the portal would refuse, such as a missing HSN code, and asks what the app cannot know. Credit notes, exports, reverse charge, advances and marketplace sales are not in the file. Litres are written as millilitres, because guides disagree on whether the portal accepts litres.

The file follows the [GSTR-1 format of GSTN](https://developer.gst.gov.in), "Save GSTR1 data" version 4.1. It has not been uploaded to the real portal yet. Let your accountant check it before you file.
