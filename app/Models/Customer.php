<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class Customer extends Model
{
    protected $fillable=['code','name','customer_type','phone','whatsapp_phone','email','gstin','status','notes'];
    public function addresses() { return $this->hasMany(CustomerAddress::class); }
    public function productPrices() { return $this->hasMany(CustomerProductPrice::class); }
}