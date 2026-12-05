<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class Order extends Model
{
    protected $fillable=['order_number','customer_id','customer_address_id','created_by','source','status','payment_status','ordered_at','delivery_date','subtotal','discount_total','tax_total','grand_total','customer_note','internal_note'];
    protected function casts(): array{return ['ordered_at'=>'datetime','delivery_date'=>'date','subtotal'=>'decimal:2','discount_total'=>'decimal:2','tax_total'=>'decimal:2','grand_total'=>'decimal:2'];}
    public function customer(){return $this->belongsTo(Customer::class);}
    public function address(){return $this->belongsTo(CustomerAddress::class,'customer_address_id');}
    public function items(){return $this->hasMany(OrderItem::class);}
    public function statusHistory(){return $this->hasMany(OrderStatusHistory::class);}
    public function reservations(){return $this->hasMany(StockReservation::class);}
}