<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class Supplier extends Model
{
    protected $fillable=['code','name','contact_person','phone','email','gstin','address','opening_balance','status'];
    protected function casts(): array { return ['opening_balance'=>'decimal:2']; }
    public function purchaseOrders(){return $this->hasMany(PurchaseOrder::class);}
}