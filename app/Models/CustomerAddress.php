<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class CustomerAddress extends Model
{
    protected $fillable=['customer_id','label','contact_name','phone','address_line1','address_line2','landmark','area','city','district','state','postal_code','latitude','longitude','is_default','delivery_instructions'];
    protected function casts(): array { return ['latitude'=>'decimal:7','longitude'=>'decimal:7','is_default'=>'boolean']; }
    public function customer() { return $this->belongsTo(Customer::class); }
}