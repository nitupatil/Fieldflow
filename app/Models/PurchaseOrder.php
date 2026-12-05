<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class PurchaseOrder extends Model
{
    protected $fillable=['order_number','supplier_id','created_by','status','order_date','expected_date','supplier_reference','subtotal','tax_total','grand_total','notes'];
    protected function casts(): array { return ['order_date'=>'date','expected_date'=>'date','subtotal'=>'decimal:2','tax_total'=>'decimal:2','grand_total'=>'decimal:2']; }
    public function supplier(){return $this->belongsTo(Supplier::class);}
    public function items(){return $this->hasMany(PurchaseOrderItem::class);}
    public function receipts(){return $this->hasMany(GoodsReceipt::class);}
}