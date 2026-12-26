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
    raise ValueError("operation must be simple_interest, compound_interest or emi.")
