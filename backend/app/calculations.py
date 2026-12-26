"""Explicit-input financial calculators using Decimal arithmetic."""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

CENT=Decimal("0.01")
def D(value,name):
    try: result=Decimal(str(value))
    except (InvalidOperation,ValueError,TypeError): raise ValueError(f"{name} must be a valid number.")
    if not result.is_finite(): raise ValueError(f"{name} must be finite.")
    return result

def calculate(payload):
    operation=payload.get("operation")
    if operation=="transaction_total":
        quantity=D(payload.get("quantity"),"quantity")
        unit_price=D(payload.get("unit_price"),"unit_price")
        additional_costs=D(payload.get("additional_costs",0),"additional_costs")
        if quantity<=0 or unit_price<0 or additional_costs<0:
            raise ValueError("quantity must be positive; unit_price and additional_costs cannot be negative.")
        subtotal=quantity*unit_price
        total=subtotal+additional_costs
        return {"operation":operation,"inputs":{"quantity":str(quantity),"unit_price":str(unit_price),"additional_costs":str(additional_costs)},
          "formula":"total = quantity × unit price + explicitly entered additional costs",
          "subtotal":str(subtotal.quantize(CENT,rounding=ROUND_HALF_UP)),
          "total_consideration":str(total.quantize(CENT,rounding=ROUND_HALF_UP)),
          "assumptions":["Taxes, stamp duty, brokerage and other costs are excluded unless entered as additional_costs."]}
    if operation=="ownership_percentage":
        owned=D(payload.get("shares_owned"),"shares_owned")
        total_shares=D(payload.get("total_shares"),"total_shares")
        if owned<0 or total_shares<=0 or owned>total_shares:
            raise ValueError("shares_owned must be between zero and total_shares; total_shares must be positive.")
        percentage=(owned/total_shares)*Decimal(100)
        return {"operation":operation,"inputs":{"shares_owned":str(owned),"total_shares":str(total_shares)},
          "formula":"ownership % = shares owned ÷ total shares × 100",
          "ownership_percentage":str(percentage.quantize(Decimal("0.0001"),rounding=ROUND_HALF_UP))}
    if operation=="equity_value":
        shares=D(payload.get("shares"),"shares")
        price=D(payload.get("price_per_share"),"price_per_share")
        if shares<0 or price<0: raise ValueError("shares and price_per_share cannot be negative.")
        value=shares*price
        return {"operation":operation,"inputs":{"shares":str(shares),"price_per_share":str(price)},
          "formula":"equity value = number of shares × price per share",
          "equity_value":str(value.quantize(CENT,rounding=ROUND_HALF_UP)),
          "assumptions":["This is arithmetic only; it is not a fair-value opinion."]}
    if operation=="gain_loss":
        purchase=D(payload.get("purchase_cost"),"purchase_cost")
        sale=D(payload.get("sale_proceeds"),"sale_proceeds")
        costs=D(payload.get("additional_costs",0),"additional_costs")
        if purchase<0 or sale<0 or costs<0:
            raise ValueError("purchase_cost, sale_proceeds and additional_costs cannot be negative.")
        result=sale-purchase-costs
        return {"operation":operation,"inputs":{"purchase_cost":str(purchase),"sale_proceeds":str(sale),"additional_costs":str(costs)},
          "formula":"gain or loss = sale proceeds − purchase cost − additional costs",
          "gain_or_loss":str(result.quantize(CENT,rounding=ROUND_HALF_UP)),
          "classification":"gain" if result>=0 else "loss",
          "assumptions":["Tax treatment and unentered transaction costs are excluded."]}
    if operation=="property_value":
        area=D(payload.get("area"),"area")
        rate=D(payload.get("rate_per_unit"),"rate_per_unit")
        additional=D(payload.get("additional_costs",0),"additional_costs")
        if area<=0 or rate<0 or additional<0:
            raise ValueError("area must be positive; rate_per_unit and additional_costs cannot be negative.")
        base=area*rate
        return {"operation":operation,"inputs":{"area":str(area),"rate_per_unit":str(rate),"additional_costs":str(additional)},
          "formula":"indicative base value = area × entered rate per area unit",
          "area_value":str(base.quantize(CENT,rounding=ROUND_HALF_UP)),
          "total_with_entered_costs":str((base+additional).quantize(CENT,rounding=ROUND_HALF_UP)),
          "assumptions":["Area and rate must use matching units (for example, sq ft and INR per sq ft).",
            "This is arithmetic, not a property valuation opinion."]}
    if operation=="roi_percent":
        investment=D(payload.get("investment"),"investment")
        gain=D(payload.get("gain"),"gain")
        if investment<=0: raise ValueError("investment must be greater than zero.")
        return {"operation":operation,"inputs":{"investment":str(investment),"gain":str(gain)},
          "formula":"ROI % = gain ÷ investment × 100",
          "roi_percentage":str((gain/investment*Decimal(100)).quantize(Decimal("0.0001"),rounding=ROUND_HALF_UP))}
    if operation=="rental_yield_percent":
        annual_rent=D(payload.get("annual_rent"),"annual_rent")
        property_value=D(payload.get("property_value"),"property_value")
        if annual_rent<0 or property_value<=0: raise ValueError("annual_rent cannot be negative and property_value must be positive.")
        return {"operation":operation,"inputs":{"annual_rent":str(annual_rent),"property_value":str(property_value)},
          "formula":"gross rental yield % = annual rent ÷ property value × 100",
          "gross_rental_yield_percentage":str((annual_rent/property_value*Decimal(100)).quantize(Decimal("0.0001"),rounding=ROUND_HALF_UP)),
          "assumptions":["Gross yield excludes vacancy, tax, maintenance, financing and transaction costs."]}
    principal=D(payload.get("principal"),"principal")
    if principal<=0: raise ValueError("principal must be greater than zero.")
    annual_rate=D(payload.get("annual_rate_percent"),"annual_rate_percent")
    if annual_rate<0 or annual_rate>1000: raise ValueError("annual_rate_percent must be between 0 and 1000.")
    months=int(payload.get("months",0))
    if not 1<=months<=1200: raise ValueError("months must be between 1 and 1200.")
    rate=annual_rate/Decimal("1200")
    if operation=="simple_interest":
        interest=principal*annual_rate/Decimal("100")*Decimal(months)/Decimal("12")
        total=principal+interest
        return {"operation":operation,"inputs":{"principal":str(principal),"annual_rate_percent":str(annual_rate),"months":months},
          "formula":"interest = principal × annual rate × time","interest":str(interest.quantize(CENT,rounding=ROUND_HALF_UP)),
          "total_payable":str(total.quantize(CENT,rounding=ROUND_HALF_UP)),"assumptions":["No interim payments","Rate remains constant","No fees, taxes or penalties"]}
    if operation=="compound_interest":
        frequency=int(payload.get("compounds_per_year",12))
        if frequency not in {1,2,4,12,365}: raise ValueError("compounds_per_year must be 1, 2, 4, 12 or 365.")
        periods=Decimal(months)*Decimal(frequency)/Decimal(12)
        factor=Decimal(1)+annual_rate/Decimal(100*frequency)
        amount=principal*(factor**periods)
        interest=amount-principal
        return {"operation":operation,"inputs":{"principal":str(principal),"annual_rate_percent":str(annual_rate),"months":months,"compounds_per_year":frequency},
          "formula":"A = P × (1 + r/n)^(n×t)","interest":str(interest.quantize(CENT,rounding=ROUND_HALF_UP)),
          "total_payable":str(amount.quantize(CENT,rounding=ROUND_HALF_UP)),"assumptions":["Fixed nominal annual rate","No interim payments, fees or taxes"]}
    if operation=="emi":
        if rate==0: payment=principal/Decimal(months)
        else: payment=principal*rate*(Decimal(1)+rate)**months/((Decimal(1)+rate)**months-Decimal(1))
        payment=payment.quantize(CENT,rounding=ROUND_HALF_UP)
        balance=principal
        schedule=[]
        total_interest=Decimal(0)
        for month in range(1,months+1):
            interest=(balance*rate).quantize(CENT,rounding=ROUND_HALF_UP)
            paid=min(payment,balance+interest)
            principal_paid=paid-interest
            balance=max(Decimal(0),balance-principal_paid)
            total_interest+=interest
            if month<=months: schedule.append({"month":month,"emi":str(paid),"interest":str(interest),
              "principal":str(principal_paid.quantize(CENT,rounding=ROUND_HALF_UP)),"closing_balance":str(balance.quantize(CENT,rounding=ROUND_HALF_UP))})
        total_paid=sum((Decimal(x["emi"]) for x in schedule),Decimal(0))
        return {"operation":operation,"inputs":{"principal":str(principal),"annual_rate_percent":str(annual_rate),"months":months},
          "formula":"EMI = P × r × (1+r)^n / ((1+r)^n − 1)","monthly_emi":str(payment),
          "total_interest":str(total_interest.quantize(CENT,rounding=ROUND_HALF_UP)),
          "total_payment":str(total_paid.quantize(CENT,rounding=ROUND_HALF_UP)),
          "amortisation_schedule":schedule,"assumptions":["Monthly reducing-balance method","Constant annual nominal rate divided by 12","No fees, insurance, penalties or rate resets"]}
    raise ValueError("operation must be simple_interest, compound_interest, emi, transaction_total, ownership_percentage, equity_value, gain_loss, property_value, roi_percent or rental_yield_percent.")
