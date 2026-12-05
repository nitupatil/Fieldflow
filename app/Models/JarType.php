<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class JarType extends Model
{
    protected $fillable=['code','name','capacity_litres','replacement_value','is_active'];
    protected function casts():array{return ['capacity_litres'=>'decimal:2','replacement_value'=>'decimal:2','is_active'=>'boolean'];}
}